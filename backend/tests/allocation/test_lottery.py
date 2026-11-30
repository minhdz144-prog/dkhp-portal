"""T6 — BỐC THĂM KIỂM CHỨNG ĐƯỢC (RFC 3797; claude-02 mục 3).

Công thức là HỢP ĐỒNG CÔNG BỐ (SV tự kiểm bằng trình duyệt, P3) → test viết thẳng công thức bằng hashlib,
không gọi lại hàm cần kiểm. Kèm: đổi 1 biên nhận / số công cộng → khóa khác; nhóm cũ trước; đều trong nhóm (χ²);
dò 10⁴ mã SV không ra mã lượt.
`lottery-vectors.json` = bộ vector dùng chung cho vitest (P3): sinh lại bằng `REGEN_VECTORS=1`.
"""

import hashlib
import hmac
import json
import os
from pathlib import Path
from typing import Any

from app.allocation.canonical import canonical_json, hmac_sha256_hex, sha256_hex
from app.allocation.lottery import (
    ALGORITHM_VERSION,
    beacon,
    commitment,
    derive_secret,
    lottery_order,
    lottery_seed,
    lottery_token,
    new_nonce,
    receipt,
    tier_of,
    wish_canonical,
)
from app.allocation.types import Participant, Prefs, WishCourse

from .market import PREFS_OFF, hex_of

VECTORS = Path(__file__).resolve().parents[1] / "fixtures" / "allocation" / "lottery-vectors.json"


def h(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def person(i: int, cohort: int = 2024, receipt_: str | None = None) -> Participant:
    return {
        "studentId": f"sv{i}",
        "cohort": cohort,
        "receipt": receipt_ or hex_of(f"rc{i}", 64),
        "courses": [],
        "prefs": PREFS_OFF,
        "fixed": [],
        "scores": {},
    }


# ---------------------------------------------------------------- công thức (nhãn miền)
def test_canonical_json_is_sorted_compact_utf8() -> None:
    assert canonical_json({"b": [1, {"z": None, "a": True}], "a": "Đợt"}) == '{"a":"Đợt","b":[1,{"a":true,"z":null}]}'
    assert sha256_hex("abc") == h("abc")
    assert hmac_sha256_hex("k", "m") == hmac.new(b"k", b"m", hashlib.sha256).hexdigest()


def test_formulas_use_domain_labels() -> None:
    key, period = "k" * 64, "6745f0a1b2c3d4e5f6a7b8c9"
    secret = derive_secret(key, period)
    assert secret == hmac.new(key.encode(), f"NTT-NV/1/secret|{period}".encode(), hashlib.sha256).hexdigest()
    assert commitment(secret) == h(f"NTT-NV/1/commit|{secret}")
    wish = wish_canonical([{"courseId": "c1", "sectionIds": ["s2", "s1", "s2"]}], PREFS_OFF)
    assert wish == canonical_json(
        {"courses": [{"courseId": "c1", "sectionIds": ["s1", "s2"]}], "prefs": PREFS_OFF}
    )  # lớp chấp nhận là TẬP: sắp + bỏ trùng
    rc = receipt("n" * 32, period, commitment(secret), wish)
    assert rc == h(f"NTT-NV/1/receipt|{'n' * 32}|{period}|{commitment(secret)}|{wish}")
    assert beacon(["b", "a"]) == h("NTT-NV/1/beacon|a\nb")
    seed = lottery_seed(secret, beacon([rc]), "rand")
    assert seed == h(f"NTT-NV/1/seed|{secret}|{beacon([rc])}|rand")
    assert lottery_token(seed, rc) == h(f"NTT-NV/1/token|{seed}|{rc}")
    assert ALGORITHM_VERSION == "NTT-NV/1"


def test_nonce_is_128_bit_hex_and_fresh() -> None:
    a, b = new_nonce(), new_nonce()
    assert len(a) == 32 and int(a, 16) >= 0 and a != b


def test_wish_canonical_keeps_course_order_and_prefs_shape() -> None:
    prefs: Prefs = {"avoidEarly": True, "avoidEvening": False, "compactDays": True, "freeDay": 7, "minimizeGaps": False}
    courses: list[WishCourse] = [{"courseId": "b", "sectionIds": []}, {"courseId": "a", "sectionIds": []}]
    text = wish_canonical(courses, prefs)
    assert json.loads(text)["courses"][0]["courseId"] == "b"  # thứ tự ưu tiên GIỮ NGUYÊN
    assert set(json.loads(text)["prefs"]) == {"avoidEarly", "avoidEvening", "compactDays", "freeDay", "minimizeGaps"}


# ---------------------------------------------------------------- mỗi đầu vào đều ảnh hưởng khóa
def test_changing_any_input_changes_seed() -> None:
    secret = derive_secret("k" * 64, "p1")
    receipts = [hex_of(f"r{i}", 64) for i in range(5)]
    base = lottery_seed(secret, beacon(receipts), "drand-1")
    changed = [*receipts[:-1], hex_of("other", 64)]
    assert lottery_seed(secret, beacon(changed), "drand-1") != base  # 1 biên nhận
    assert lottery_seed(secret, beacon(receipts), "drand-2") != base  # số công cộng
    assert lottery_seed(derive_secret("k" * 64, "p2"), beacon(receipts), "drand-1") != base  # bí mật (đợt khác)
    assert beacon(list(reversed(receipts))) == beacon(receipts)  # thứ tự nộp không ảnh hưởng


def test_older_cohort_first_when_priority_cohort() -> None:
    people = [person(0, 2025), person(1, 2023), person(2, 2024), person(3, 2023)]
    seed = h("seed")
    order = lottery_order(people, seed, "cohort")
    assert [o["participant"]["cohort"] for o in order] == [2023, 2023, 2024, 2025]
    assert [o["tier"] for o in order] == [2023, 2023, 2024, 2025]
    flat = lottery_order(people, seed, "none")
    assert {o["tier"] for o in flat} == {0}
    assert [o["token"] for o in flat] == sorted(o["token"] for o in flat)
    assert tier_of(2024, "cohort") == 2024 and tier_of(2024, "none") == 0


def test_order_is_uniform_within_tier_chi_square() -> None:
    """5 SV cùng nhóm × 2.000 khóa: số lần đứng đầu ≈ 400/SV; χ² (4 bậc tự do) < 18,47 (mức ý nghĩa 0,001)."""
    people = [person(i) for i in range(5)]
    firsts = [0] * 5
    for k in range(2000):
        order = lottery_order(people, h(f"chi|{k}"), "none")
        firsts[int(order[0]["participant"]["studentId"][2:])] += 1
    chi2 = sum((f - 400) ** 2 / 400 for f in firsts)
    assert chi2 < 18.47, (firsts, chi2)


def test_tokens_cannot_be_traced_back_from_student_codes() -> None:
    """RT7: mã SV có cấu trúc (≤ 10⁴ giá trị / tiền tố) — kẻ biết khóa thử hết 10⁴ mã cũng không khớp mã lượt nào,
    vì mã lượt băm từ BIÊN NHẬN (có nonce 128 bit), không từ mã SV."""
    codes = [f"245101{n:04d}" for n in range(10_000)]
    people = [{**person(i), "studentId": codes[i * 997]} for i in range(10)]
    seed = h("published-seed")
    tokens = {o["token"] for o in lottery_order(people, seed, "none")}  # type: ignore[arg-type]
    guesses = {lottery_token(seed, code) for code in codes} | {h(f"NTT-NV/1/token|{seed}|{code}") for code in codes}
    assert not (tokens & guesses)


# ---------------------------------------------------------------- bộ vector dùng chung TS ↔ Python
def build_vectors() -> dict[str, Any]:
    cases: list[dict[str, Any]] = []
    for c in range(6):
        key = hex_of(f"vector-key-{c}", 64)
        period = hex_of(f"period-{c}")
        secret = derive_secret(key, period)
        commit = commitment(secret)
        priority = "cohort" if c % 2 == 0 else "none"
        randomness = "" if c == 5 else hex_of(f"drand-{c}", 64)  # ca cuối: tắt số công cộng
        wishes: list[dict[str, Any]] = []
        for i in range(3 + c):
            courses: list[WishCourse] = [
                {
                    "courseId": hex_of(f"course-{c}-{i}-{k}"),
                    "sectionIds": sorted({hex_of(f"sec-{c}-{i}-{k}-{j}") for j in range(k)}),
                }
                for k in range(1 + (i + c) % 3)
            ]
            prefs: Prefs = {
                "avoidEarly": (i + c) % 2 == 0,
                "avoidEvening": i % 3 == 0,
                "compactDays": c % 3 == 0,
                "freeDay": None if i % 4 == 0 else 2 + (i + c) % 7,
                "minimizeGaps": i % 2 == 1,
            }
            nonce = hex_of(f"nonce-{c}-{i}", 32)
            wish = wish_canonical(courses, prefs)
            wishes.append(
                {
                    "cohort": 2023 + (i + c) % 3,
                    "nonce": nonce,
                    "courses": courses,
                    "prefs": prefs,
                    "wishCanonical": wish,
                    "receipt": receipt(nonce, period, commit, wish),
                }
            )
        receipts = [w["receipt"] for w in wishes]
        bc = beacon(receipts)
        seed = lottery_seed(secret, bc, randomness)
        people = [person(i, w["cohort"], w["receipt"]) for i, w in enumerate(wishes)]
        order = lottery_order(people, seed, priority)
        cases.append(
            {
                "key": key,
                "periodId": period,
                "secret": secret,
                "commitment": commit,
                "priority": priority,
                "randomness": randomness,
                "wishes": wishes,
                "receipts": sorted(receipts),
                "beacon": bc,
                "seed": seed,
                "order": [
                    {"position": n + 1, "receipt": o["participant"]["receipt"], "tier": o["tier"], "token": o["token"]}
                    for n, o in enumerate(order)
                ],
            }
        )
    return {"version": ALGORITHM_VERSION, "cases": cases}


def test_shared_vectors_match_python() -> None:
    data = build_vectors()
    if os.environ.get("REGEN_VECTORS") == "1":
        VECTORS.parent.mkdir(parents=True, exist_ok=True)
        VECTORS.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    assert json.loads(VECTORS.read_text(encoding="utf-8")) == data
    assert len(data["cases"]) >= 6
