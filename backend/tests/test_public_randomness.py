"""M1 — SỐ NGẪU NHIÊN CÔNG CỘNG (drand quicknet / fake / off) — RFC 3797: nguồn ngẫu nhiên TƯƠNG LAI, ngoài tầm ảnh
hưởng.

drand giả lập bằng `httpx.MockTransport` (tấm chắn của conftest chặn mọi request ra mạng thật). Hằng chuỗi/chu
kỳ/genesis đối chiếu với `https://api.drand.sh/<chain>/info` (kiểm 25/11/2026) + vòng 1000 thật: randomness =
sha256(chữ ký).
"""

import hashlib
import json
from datetime import UTC, datetime, timedelta

import httpx
import pytest

from app.services import public_randomness as pr

# Vòng 1000 THẬT của quicknet (lấy từ api.drand.sh 25/11/2026)
ROUND_1000 = {
    "round": 1000,
    "randomness": "fe290beca10872ef2fb164d2aa4442de4566183ec51c56ff3cd603d930e54fdd",
    "signature": "b44679b9a59af2ec876b1a6b1ad52ea9b1615fc3982b19576350f93447cb1125e342b73a8dd2bacbe47e4b6b63ed5e39",
}
FROZEN = datetime(2026, 11, 25, 3, 0, 7, tzinfo=UTC)


def test_drand_constants_are_quicknet() -> None:
    assert pr.DRAND_CHAIN_HASH == "52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971"
    assert pr.DRAND_GENESIS == 1692803367 and pr.DRAND_PERIOD_S == 3
    assert hashlib.sha256(bytes.fromhex(ROUND_1000["signature"])).hexdigest() == ROUND_1000["randomness"]


def test_round_math_matches_spec() -> None:
    """Vòng 1 bắt đầu ĐÚNG lúc genesis; vòng r phát lúc genesis + (r−1)·chu kỳ; vòng hiện tại = ⌊(t − genesis)/chu
    kỳ⌋ + 1."""
    genesis = datetime.fromtimestamp(pr.DRAND_GENESIS, UTC)
    assert pr.round_time(1) == genesis
    assert pr.round_time(1000) == datetime.fromtimestamp(1692806364, UTC)
    assert pr.round_at(genesis) == 1
    assert pr.round_at(genesis + timedelta(seconds=2.9)) == 1
    assert pr.round_at(genesis + timedelta(seconds=3)) == 2
    for r in (1, 2, 999, 1000, 123456):
        assert pr.round_at(pr.round_time(r)) == r


def test_drand_round_is_chosen_in_the_future() -> None:
    """Lúc CHỐT, vòng R = vòng đầu tiên phát ≥ giờ chốt + 30 s → chưa ai biết giá trị (kể cả bên vận hành)."""
    b = pr.plan_round("drand", FROZEN)
    assert b["mode"] == "drand" and b["round"] is not None
    assert b["roundTime"] >= FROZEN + pr.LEAD
    assert pr.round_time(b["round"] - 1) < FROZEN + pr.LEAD  # vòng ĐẦU TIÊN thỏa
    assert b["roundTime"] == pr.round_time(b["round"])
    assert not pr.is_ready(b, FROZEN + timedelta(seconds=29)) and pr.is_ready(b, b["roundTime"])


def test_fake_and_off_are_ready_at_once() -> None:
    fake = pr.plan_round("fake", FROZEN)
    off = pr.plan_round("off", FROZEN)
    assert pr.is_ready(fake, FROZEN) and pr.is_ready(off, FROZEN)  # E2E / quay video không phải chờ 30 s
    assert off["round"] is None


async def test_fake_value_is_deterministic_and_off_is_empty() -> None:
    fake = pr.plan_round("fake", FROZEN)
    v1, v2 = await pr.fetch(fake), await pr.fetch(fake)
    assert v1 == v2 == hashlib.sha256(f"fake|{fake['round']}".encode()).hexdigest()
    assert await pr.fetch(pr.plan_round("off", FROZEN)) == ""


def _drand(handler: object) -> httpx.MockTransport:
    return httpx.MockTransport(handler)  # type: ignore[arg-type]


async def test_drand_fetch_checks_round_and_signature_hash() -> None:
    seen: list[str] = []

    def ok(req: httpx.Request) -> httpx.Response:
        seen.append(str(req.url))
        return httpx.Response(200, json=ROUND_1000)

    b: pr.Beacon = {"mode": "drand", "round": 1000, "roundTime": pr.round_time(1000)}
    assert await pr.fetch(b, transport=_drand(ok)) == ROUND_1000["randomness"]
    assert seen[0].endswith(f"/{pr.DRAND_CHAIN_HASH}/public/1000")
    assert pr.round_link(1000) == f"https://api.drand.sh/{pr.DRAND_CHAIN_HASH}/public/1000"

    def wrong_round(_req: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={**ROUND_1000, "round": 999})

    def tampered(_req: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={**ROUND_1000, "randomness": "00" * 32})

    for handler in (wrong_round, tampered):
        with pytest.raises(pr.RandomnessUnavailable):
            await pr.fetch(b, transport=_drand(handler))


async def test_drand_tries_next_host_then_fails_without_falling_back_to_off() -> None:
    calls: list[str] = []

    def flaky(req: httpx.Request) -> httpx.Response:
        calls.append(req.url.host)
        if len(calls) == 1:
            raise httpx.ConnectError("mất mạng", request=req)
        return httpx.Response(200, content=json.dumps(ROUND_1000).encode())

    b: pr.Beacon = {"mode": "drand", "round": 1000, "roundTime": pr.round_time(1000)}
    assert await pr.fetch(b, transport=_drand(flaky)) == ROUND_1000["randomness"]
    assert len(set(calls)) == 2  # máy chủ dự phòng

    def down(req: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("mất mạng", request=req)

    with pytest.raises(pr.RandomnessUnavailable):
        await pr.fetch(b, transport=_drand(down))  # KHÔNG tự hạ xuống "off" — PĐT thử lại


def test_pytest_runs_with_fake_randomness_and_a_test_key() -> None:
    from app.core.config import settings

    assert settings.public_randomness == "fake"
    assert len(settings.lottery_key.get_secret_value()) >= 32
