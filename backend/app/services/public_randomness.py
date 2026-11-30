"""SỐ NGẪU NHIÊN CÔNG CỘNG cho bốc thăm nguyện vọng (Gđ 12 — RFC 3797: nguồn ngẫu nhiên TƯƠNG LAI, ngoài tầm tay bên
tổ chức).

Lúc CHỐT danh sách: chọn vòng drand R = vòng ĐẦU TIÊN phát ≥ giờ chốt + 30 s và công bố R → lúc đó chưa ai biết giá trị
(kể cả người vận hành biết bí mật + mọi biên nhận) → không "mài" được thứ tự bằng tài khoản ảo.

Chế độ (`PUBLIC_RANDOMNESS`, ghi vào lần chạy lúc chốt — đổi env sau đó không đổi lần chạy cũ):
- `drand`: League of Entropy, mạng **quicknet** (chu kỳ 3 s, chữ ký BLS không xâu chuỗi). Kiểm 25/11/2026 từ
  `https://api.drand.sh/<chain>/info`: genesis 1692803367, period 3. Giá trị = sha256(chữ ký) — server kiểm lại công
  thức này (không kiểm chữ ký BLS: cần thư viện → SV đối chiếu trên trang drand qua `round_link`). Lỗi mạng → báo
  PĐT thử lại, KHÔNG tự hạ xuống `off`.
- `fake`: H("fake|" + R), CÓ NGAY (kiểm thử, E2E, quay video — không phải chờ 30 s). Cấm trên Vercel (`config.py`).
- `off`: không dùng (chuỗi rỗng) — đảm bảo yếu hơn, trang ghi rõ.
"""

import hashlib
import math
import time
from datetime import UTC, datetime, timedelta
from typing import Any, TypedDict

import httpx

from app.core.config import RandomnessMode

DRAND_CHAIN_HASH = "52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971"  # quicknet
DRAND_GENESIS = 1692803367
DRAND_PERIOD_S = 3
DRAND_HOSTS = ("https://api.drand.sh", "https://api2.drand.sh", "https://api3.drand.sh", "https://drand.cloudflare.com")
LEAD = timedelta(seconds=30)
FETCH_BUDGET_S = 5.0


class RandomnessUnavailable(Exception):
    """Không lấy được (hoặc không tin được) giá trị vòng drand — PĐT thử lại sau."""


class Beacon(TypedDict):
    mode: RandomnessMode
    round: int | None
    roundTime: datetime


def round_time(r: int) -> datetime:
    """Vòng r phát lúc genesis + (r − 1)·chu kỳ (vòng 1 = đúng lúc genesis)."""
    return datetime.fromtimestamp(DRAND_GENESIS + (r - 1) * DRAND_PERIOD_S, UTC)


def round_at(t: datetime) -> int:
    """Vòng hiện hành tại t = ⌊(t − genesis)/chu kỳ⌋ + 1."""
    return math.floor((t.timestamp() - DRAND_GENESIS) / DRAND_PERIOD_S) + 1


def plan_round(mode: RandomnessMode, frozen_at: datetime) -> Beacon:
    if mode == "drand":
        target = frozen_at + LEAD
        r = round_at(target)
        if round_time(r) < target:
            r += 1
        return {"mode": "drand", "round": r, "roundTime": round_time(r)}
    if mode == "fake":
        return {"mode": "fake", "round": round_at(frozen_at), "roundTime": frozen_at}
    return {"mode": "off", "round": None, "roundTime": frozen_at}


def is_ready(b: Beacon, now: datetime) -> bool:
    return now >= b["roundTime"]


def round_link(r: int) -> str:
    return f"{DRAND_HOSTS[0]}/{DRAND_CHAIN_HASH}/public/{r}"


def _checked(data: Any, r: int) -> str:
    """Giá trị vòng r nếu phản hồi tự nhất quán: đúng số vòng + randomness = sha256(chữ ký)."""
    if not isinstance(data, dict) or data.get("round") != r:  # pyright: ignore[reportUnknownMemberType]
        raise RandomnessUnavailable("drand trả sai số vòng")
    randomness, signature = data.get("randomness"), data.get("signature")  # pyright: ignore[reportUnknownMemberType]
    if not isinstance(randomness, str) or not isinstance(signature, str):
        raise RandomnessUnavailable("drand thiếu trường")
    try:
        digest = hashlib.sha256(bytes.fromhex(signature)).hexdigest()
    except ValueError as e:
        raise RandomnessUnavailable("chữ ký drand không phải hex") from e
    if digest != randomness.lower():
        raise RandomnessUnavailable("randomness ≠ sha256(chữ ký)")
    return digest


async def fetch(b: Beacon, *, transport: httpx.AsyncBaseTransport | None = None) -> str:
    """Giá trị số ngẫu nhiên công cộng của lần chạy (chỉ gọi khi `is_ready`)."""
    r = b["round"]
    if b["mode"] == "off" or r is None:
        return ""
    if b["mode"] == "fake":
        return hashlib.sha256(f"fake|{r}".encode()).hexdigest()
    deadline = time.monotonic() + FETCH_BUDGET_S
    last: Exception | None = None
    async with httpx.AsyncClient(transport=transport, timeout=2.5, follow_redirects=False) as client:
        for host in DRAND_HOSTS:
            if time.monotonic() >= deadline:
                break
            try:
                res = await client.get(f"{host}/{DRAND_CHAIN_HASH}/public/{r}")
                if res.status_code != 200:
                    raise RandomnessUnavailable(f"drand {host} → HTTP {res.status_code}")
                return _checked(res.json(), r)
            except (httpx.HTTPError, ValueError, RandomnessUnavailable) as e:
                last = e
                if isinstance(e, RandomnessUnavailable) and "HTTP" not in str(e):
                    raise  # dữ liệu sai (không phải lỗi mạng) → không thử máy khác, báo ngay
    raise RandomnessUnavailable(f"không lấy được vòng drand {r}: {last}")
