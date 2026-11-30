"""TÍNH CHẤT của cơ chế phân bổ (claude-02 mục 10) — chứng minh bằng máy trên bài nhỏ, KÈM ĐIỀU KIỆN:

- T1 khả thi (chỗ, lịch, tín chỉ, tiên quyết, trùng HP, lớp chấp nhận) — 500 thị trường ngẫu nhiên.
- T3 không lợi khi khai gian — CHỈ KHI thứ tự CỐ ĐỊNH (không phụ thuộc/không đoán được từ nội dung nguyện
  vọng: mã lượt băm từ biên nhận có nonce + số ngẫu nhiên công cộng tương lai) và tìm kiếm không bị cắt;
  "thế giới đóng" (không có kênh đăng ký trực tiếp song song — P2 chặn cứng).
  Đột biến "vòng rắn" (mỗi vòng 1 HP, đảo chiều — kiểu HBS) PHẢI bị bắt.
- T4 Pareto — CHỈ KHI sở thích chặt (không SV nào bàng quan giữa 2 gói khác nhau).
- T5 tất định — hoán vị dữ liệu vào / đổi PYTHONHASHSEED → cùng mã kết quả.
- T7 lý do + chỗ còn tại lượt đúng (oracle).
"""

import copy
import itertools
import os
import random
import subprocess
import sys
from collections import Counter
from pathlib import Path

from app.allocation.mechanism import allocate, allocate_in_order
from app.allocation.types import AllocationInput, OfferedSection, Ordered, Participant
from app.rules.prerequisites import check_prerequisites
from app.rules.types import Slot

from .market import (
    acceptable_bundles,
    available,
    bundle_feasible,
    capacity_ok,
    fixed_order,
    fixed_slots_of,
    gen_market,
    misreports,
    open_accepted,
    oracle_reason,
    sections_conflict,
    tie_heavy_digests,
    utility,
)

BACKEND = Path(__file__).resolve().parents[2]


# ---------------------------------------------------------------- T1 khả thi
def test_t1_allocation_is_always_feasible() -> None:
    for seed in range(500):
        inp = gen_market(seed + 1000, students=(2, 6), courses=(2, 4), sections=(1, 3), capacity=(1, 2))
        out = allocate(inp)
        by_id = {s["id"]: s for s in inp["sections"]}
        courses = {c["id"]: c for c in inp["courses"]}
        people = {p["studentId"]: p for p in inp["participants"]}
        used: Counter[str] = Counter()
        for r in out["results"]:
            p = people[r["studentId"]]
            wish = {w["courseId"]: w for w in p["courses"]}
            picked: list[tuple[str, OfferedSection]] = []
            for pk in r["picks"]:
                s = by_id[pk["sectionId"]]
                assert s["courseId"] == pk["courseId"] and s["status"] == "open", seed
                w = wish[pk["courseId"]]
                assert not w["sectionIds"] or s["id"] in w["sectionIds"], seed  # chỉ lớp SV chấp nhận
                assert check_prerequisites(courses[pk["courseId"]]["prerequisites"], p["scores"])["ok"], seed
                used[s["id"]] += 1
                picked.append((pk["courseId"], s))
            ids = [pk["courseId"] for pk in r["picks"]]
            assert len(set(ids)) == len(ids), seed
            assert not set(ids) & {f["courseId"] for f in p["fixed"]}, seed  # luật 5 với lớp đã đăng ký
            assert bundle_feasible(p, inp, picked), seed  # luật 3 giữa các lớp + luật 4
            fixed = fixed_slots_of(p)
            assert not any(sections_conflict(s["schedule"], fixed) for _, s in picked), seed
        for sid, n in used.items():
            assert n <= inp["remaining"][sid], seed  # luật 6


# ---------------------------------------------------------------- T3 không lợi khi khai gian (thứ tự cố định)
def strategyproof_violations(
    inp: AllocationInput, order: list[Ordered], prefs_options: int, rng_seed: int
) -> list[str]:
    rng = random.Random(rng_seed)
    truth = allocate_in_order(order, inp, detect_ties=False)
    found: list[str] = []
    for idx, o in enumerate(order):
        p = o["participant"]
        r_true = truth["results"][idx]
        if r_true["truncated"]:
            continue
        u_true = utility(p, inp, r_true["picks"])
        for lie in misreports(p, inp, rng, prefs_options):
            lied = list(order)
            lied[idx] = {**o, "participant": lie}
            r = allocate_in_order(lied, inp, detect_ties=False)["results"][idx]
            if r["truncated"]:
                continue
            if utility(p, inp, r["picks"]) > u_true:
                found.append(
                    f"{p['studentId']}: thật {p['courses']} → {r_true['picks']}; khai {lie['courses']} → {r['picks']}"
                )
    return found


def hbs_market() -> AllocationInput:
    """Phản ví dụ kinh điển của "vòng rắn" (HBS): X đông người muốn, Y chỉ A muốn. A thật lòng thích Y hơn X.
    Vòng rắn: A khai thật → vòng 1 lấy Y, X bị B lấy mất; A khai X trước → lấy X, vòng 2 Y vẫn còn
    ⇒ A có cả 2 (lợi khi khai gian).
    Bốc thăm + gói tốt nhất: A đến lượt là lấy CẢ GÓI {Y, X} → khai thật luôn tối ưu."""

    def sec(sid: str, cid: str, day: int) -> OfferedSection:
        slot: Slot = {"dayOfWeek": day, "startPeriod": 1, "endPeriod": 3, "weeks": list(range(1, 16))}
        return {"id": sid, "code": f"{cid.upper()}-01", "courseId": cid, "status": "open", "schedule": [slot]}

    off = {"avoidEarly": False, "avoidEvening": False, "compactDays": False, "freeDay": None, "minimizeGaps": False}

    def person(sid: str, courses: list[str]) -> Participant:
        return {
            "studentId": sid,
            "cohort": 2024,
            "receipt": sid * 64,
            "courses": [{"courseId": c, "sectionIds": []} for c in courses],
            "prefs": off,  # type: ignore[typeddict-item]
            "fixed": [],
            "scores": {},
        }

    return {
        "seed": "0" * 64,
        "priority": "none",
        "maxCredits": 25,
        "courses": [{"id": c, "code": c.upper(), "credits": 3, "prerequisites": []} for c in ("x", "y", "z")],
        "sections": [sec("sx", "x", 2), sec("sy", "y", 3), sec("sz", "z", 4)],
        "remaining": {"sx": 1, "sy": 1, "sz": 1},
        "participants": [person("a", ["y", "x"]), person("b", ["x", "z"])],
    }


def test_t3_hbs_counterexample_is_not_manipulable() -> None:
    inp = hbs_market()
    assert strategyproof_violations(inp, fixed_order(inp), prefs_options=2, rng_seed=0) == []


def test_t3_truthful_is_optimal_with_fixed_order() -> None:
    checked = 0
    for seed in range(80):
        inp = gen_market(seed + 3000, students=(2, 3), courses=(2, 3), sections=(1, 2), capacity=(1, 1))
        violations = strategyproof_violations(inp, fixed_order(inp), prefs_options=5, rng_seed=seed)
        assert violations == [], violations[:3]
        checked += 1
    assert checked == 80


# ---------------------------------------------------------------- T4 Pareto khi sở thích chặt
def test_t4_pareto_efficient_when_preferences_strict() -> None:
    checked = 0
    for seed in range(400):
        inp = gen_market(seed + 5000, students=(2, 3), courses=(2, 3), sections=(1, 2), capacity=(1, 1))
        people = inp["participants"]
        bundles = [acceptable_bundles(p, inp) for p in people]
        strict = all(len({utility(p, inp, b) for b in bs}) == len(bs) for p, bs in zip(people, bundles, strict=True))
        if not strict:
            continue
        out = allocate_in_order(fixed_order(inp), inp)
        current = [utility(p, inp, r["picks"]) for p, r in zip(people, out["results"], strict=True)]
        for combo in itertools.product(*bundles):
            if not capacity_ok(inp, combo):
                continue
            us = [utility(p, inp, b) for p, b in zip(people, combo, strict=True)]
            better = all(u >= c for u, c in zip(us, current, strict=True)) and any(
                u > c for u, c in zip(us, current, strict=True)
            )
            assert not better, (seed, combo)
        checked += 1
    assert checked >= 200, checked  # đo 25/11: 251 / 400 thị trường sở thích chặt


# ---------------------------------------------------------------- T5 tất định
def permuted(inp: AllocationInput, rng: random.Random) -> AllocationInput:
    q = copy.deepcopy(inp)
    rng.shuffle(q["participants"])
    rng.shuffle(q["sections"])
    rng.shuffle(q["courses"])
    for p in q["participants"]:
        rng.shuffle(p["fixed"])
        for w in p["courses"]:
            rng.shuffle(w["sectionIds"])  # lớp chấp nhận là TẬP — thứ tự HỌC PHẦN thì là sở thích, giữ nguyên
    for s in q["sections"]:
        rng.shuffle(s["schedule"])
    q["remaining"] = dict(rng.sample(list(q["remaining"].items()), len(q["remaining"])))
    return q


def test_t5_same_result_under_input_permutations() -> None:
    for seed in range(80):
        inp = gen_market(seed + 9000, students=(3, 6), courses=(2, 4), sections=(1, 3), capacity=(1, 3))
        base = allocate(inp)
        for k in range(3):
            other = allocate(permuted(inp, random.Random(k)))
            assert other["digest"] == base["digest"], seed
            assert other["results"] == base["results"], seed


def test_t5_same_digest_across_python_hash_seeds() -> None:
    """Duyệt `set` không sắp sẽ cho thứ tự khác nhau giữa các tiến trình (PYTHONHASHSEED)
    — chạy 4 tiến trình con, so mã kết quả."""
    expected = tie_heavy_digests()
    code = "from tests.allocation.market import tie_heavy_digests; print(tie_heavy_digests())"
    for hash_seed in ("0", "1", "2", "4242"):
        env = {**os.environ, "PYTHONHASHSEED": hash_seed}
        res = subprocess.run(
            [sys.executable, "-c", code], cwd=BACKEND, env=env, capture_output=True, text=True, timeout=180, check=True
        )
        assert res.stdout.strip() == expected, (hash_seed, res.stderr[-500:])


# ---------------------------------------------------------------- T7 lý do + chỗ còn tại lượt
def test_t7_reasons_and_seats_at_turn_match_oracle() -> None:
    seen: Counter[str] = Counter()
    for seed in range(300):
        inp = gen_market(seed + 7000, students=(2, 5), courses=(2, 4), sections=(1, 3), capacity=(1, 2))
        order = fixed_order(inp)
        out = allocate_in_order(order, inp)
        remaining = dict(inp["remaining"])
        for o, r in zip(order, out["results"], strict=True):
            p = o["participant"]
            assert not r["truncated"]
            expected_seats = {s["id"]: remaining.get(s["id"], 0) for w in p["courses"] for s in open_accepted(inp, w)}
            assert r["seatsAtTurn"] == expected_seats, seed
            picked = {pk["courseId"] for pk in r["picks"]}
            pending = list(r["unassigned"])
            for i, w in enumerate(p["courses"]):
                expected = oracle_reason(p, inp, remaining, i, r["picks"])
                if w["courseId"] in picked:
                    assert expected is None, (seed, w["courseId"])
                    continue
                u = pending.pop(0)
                assert (u["courseId"], u["code"]) == (w["courseId"], expected), (seed, i, u, expected)
                seen[u["code"]] += 1
                if u["code"] == "SCHEDULE_CONFLICT":
                    dom = available(p, inp, i, remaining)
                    with_seats = [s for s in open_accepted(inp, w) if remaining.get(s["id"], 0) > 0]
                    assert u.get("conflictFixed") is (bool(with_seats) and not dom), seed
                    order_of = {x["courseId"]: k for k, x in enumerate(p["courses"])}
                    for cid in u.get("conflictCourseIds", []):
                        assert cid in picked and order_of[cid] < i, seed
                        other = available(p, inp, order_of[cid], remaining)
                        assert all(sections_conflict(a["schedule"], b["schedule"]) for a in dom for b in other), seed
            assert pending == [], seed
            for pk in r["picks"]:
                remaining[pk["sectionId"]] -= 1
    # bộ sinh phủ đủ mọi lý do
    for code in (
        "CLASS_NOT_AVAILABLE",
        "DUPLICATE_COURSE",
        "PREREQUISITE_NOT_MET",
        "CLASS_FULL",
        "CREDIT_LIMIT_EXCEEDED",
        "SCHEDULE_CONFLICT",
    ):
        assert seen[code] > 0, (code, seen)
