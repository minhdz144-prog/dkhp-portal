"""BỐC THĂM KIỂM CHỨNG ĐƯỢC theo RFC 3797 (claude-02 mục 3).

    secret     = HMAC(LOTTERY_KEY, "NTT-NV/1/secret|" + periodId)        KHÔNG lưu DB (người chỉ ĐỌC DB không biết)
    commitment = H("NTT-NV/1/commit|" + secret)                          công bố lúc TẠO đợt
    receipt    = H("NTT-NV/1/receipt|" + nonce|periodId|commitment|wish) mỗi lần lưu nguyện vọng (nonce 128 bit)
    beacon     = H("NTT-NV/1/beacon|" + "\\n".join(sorted(receipts)))    lúc CHỐT danh sách
    seed       = H("NTT-NV/1/seed|" + secret|beacon|randomness)          lúc PHÂN BỔ (drand vòng R ở TƯƠNG LAI)
    token      = H("NTT-NV/1/token|" + seed|receipt)                     mã lượt; thứ tự = sắp theo (nhóm, token)

Mọi băm có NHÃN MIỀN ("NTT-NV/1/<vai>") → giá trị của vai này không dùng lại được cho vai khác.
Mã lượt băm từ BIÊN NHẬN (có nonce), không từ mã SV: mã SV có cấu trúc `{khóa}51{ngành}{nnnn}`
→ ≤ 10⁴ lần băm là dò ra (red team RT7).
"""

import secrets
from collections.abc import Iterable, Sequence

from app.allocation.canonical import canonical_json, hmac_sha256_hex, sha256_hex
from app.allocation.types import Ordered, Participant, Prefs, Priority, WishCourse

LABEL = "NTT-NV/1"
ALGORITHM_VERSION = "NTT-NV/1"
"""Ghi vào lần chạy + mã kết quả. Đổi thuật toán phân bổ → tăng phiên bản (kiểm toán lần chạy cũ vẫn dùng bản cũ)."""


def derive_secret(key: str, period_id: str) -> str:
    return hmac_sha256_hex(key, f"{LABEL}/secret|{period_id}")


def commitment(secret: str) -> str:
    return sha256_hex(f"{LABEL}/commit|{secret}")


def new_nonce() -> str:
    """128 bit từ bộ sinh số MẬT MÃ (CSPRNG) — không đoán được, không lặp."""
    return secrets.token_hex(16)


def wish_canonical(courses: Sequence[WishCourse], prefs: Prefs) -> str:
    """Nguyện vọng chuẩn hóa: học phần GIỮ thứ tự ưu tiên; lớp chấp nhận là TẬP (sắp + bỏ trùng);
    sở thích đúng 5 khóa."""
    return canonical_json(
        {
            "courses": [{"courseId": c["courseId"], "sectionIds": sorted(set(c["sectionIds"]))} for c in courses],
            "prefs": {
                "avoidEarly": bool(prefs["avoidEarly"]),
                "avoidEvening": bool(prefs["avoidEvening"]),
                "compactDays": bool(prefs["compactDays"]),
                "freeDay": prefs["freeDay"],
                "minimizeGaps": bool(prefs["minimizeGaps"]),
            },
        }
    )


def receipt(nonce: str, period_id: str, commitment_: str, wish: str) -> str:
    return sha256_hex(f"{LABEL}/receipt|{nonce}|{period_id}|{commitment_}|{wish}")


def beacon(receipts: Iterable[str]) -> str:
    """Dấu vân tay danh sách đã chốt — không phụ thuộc thứ tự nộp."""
    return sha256_hex(f"{LABEL}/beacon|" + "\n".join(sorted(receipts)))


def lottery_seed(secret: str, beacon_: str, randomness: str) -> str:
    return sha256_hex(f"{LABEL}/seed|{secret}|{beacon_}|{randomness}")


def lottery_token(seed: str, receipt_: str) -> str:
    return sha256_hex(f"{LABEL}/token|{seed}|{receipt_}")


def tier_of(cohort: int, priority: Priority) -> int:
    """Nhóm ưu tiên: khóa NHỎ (vào trường sớm hơn = năm cuối) xếp trước; `none` = cả đợt 1 nhóm."""
    return cohort if priority == "cohort" else 0


def lottery_order(participants: Sequence[Participant], seed: str, priority: Priority) -> list[Ordered]:
    rows: list[Ordered] = [
        {"participant": p, "tier": tier_of(p["cohort"], priority), "token": lottery_token(seed, p["receipt"])}
        for p in participants
    ]
    rows.sort(key=lambda o: (o["tier"], o["token"], o["participant"]["studentId"]))
    return rows
