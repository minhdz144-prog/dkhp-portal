"""T2 (tối ưu từng SV tại lượt — so oracle vét cạn), T8 (phá hòa công bố) + các ca biên của `best_bundle`."""

import random
from typing import Any

from app.allocation.bundle import best_bundle, build_market
from app.allocation.mechanism import allocate_in_order
from app.allocation.timetable_score import penalty_of, score_timetable, slot_key
from app.allocation.types import AllocationInput, BundleResult, OfferedCourse, OfferedSection, Participant, Prefs
from app.rules.types import Slot

from .market import PREFS_OFF, fixed_order, gen_market, gen_prefs, gen_slot, oracle_best


def slot(day: int, start: int, end: int, weeks: list[int] | None = None) -> Slot:
    return {"dayOfWeek": day, "startPeriod": start, "endPeriod": end, "weeks": weeks or list(range(1, 16))}


def section(sid: str, course: str, code: str, *slots: Slot, status: str = "open") -> OfferedSection:
    return {"id": sid, "code": code, "courseId": course, "status": status, "schedule": list(slots)}


def course(
    cid: str, code: str, credits: int = 3, prerequisites: list[dict[str, object]] | None = None
) -> OfferedCourse:
    return {"id": cid, "code": code, "credits": credits, "prerequisites": prerequisites or []}  # type: ignore[typeddict-item]


def student(courses: list[tuple[str, list[str]]], prefs: Prefs = PREFS_OFF, **extra: object) -> Participant:
    p: Participant = {
        "studentId": "sv",
        "cohort": 2024,
        "receipt": "r" * 64,
        "courses": [{"courseId": c, "sectionIds": s} for c, s in courses],
        "prefs": prefs,
        "fixed": [],
        "scores": {},
    }
    p.update(extra)  # type: ignore[typeddict-item]
    return p


def run(
    p: Participant,
    courses: list[OfferedCourse],
    sections: list[OfferedSection],
    remaining: dict[str, int],
    max_credits: int = 25,
    **kw: Any,
) -> BundleResult:
    return best_bundle(p, build_market(courses, sections, max_credits), remaining, **kw)


# ---------------------------------------------------------------- chấm TKB
def test_penalty_of_is_order_independent_and_matches_score_on_canonical_order() -> None:
    rng = random.Random(7)
    for _ in range(600):
        slots = [gen_slot(rng, rng.random() < 0.5) for _ in range(rng.randint(0, 8))]
        prefs = gen_prefs(rng)
        expected = score_timetable(sorted(slots, key=slot_key), prefs)["penalty"]
        assert penalty_of(slots, prefs) == expected
        rng.shuffle(slots)
        assert penalty_of(slots, prefs) == expected


# ---------------------------------------------------------------- T2: tối ưu tại lượt (oracle vét cạn)
def _check_against_oracle(inp: AllocationInput) -> tuple[int, int, int]:
    out = allocate_in_order(fixed_order(inp), inp)
    remaining = dict(inp["remaining"])
    multi = ties = 0
    for r, p in zip(out["results"], inp["participants"], strict=True):
        assert not r["truncated"]
        picks, pen = oracle_best(p, inp, remaining)
        assert r["picks"] == picks, (
            p["studentId"],
            picks,
            r["picks"],
        )  # CÙNG gói (kể cả phá hòa), không chỉ cùng giá trị
        assert r["penalty"] == pen, p["studentId"]
        multi += len(r["picks"]) >= 2
        ties += r["tie"] is True
        for pk in r["picks"]:
            remaining[pk["sectionId"]] -= 1
    return len(out["results"]), multi, ties


def test_t2_best_bundle_equals_exhaustive_oracle_at_every_turn() -> None:
    # (a) thị trường "đủ luật": lớp hủy, lớp đã đăng ký, tiên quyết, tín chỉ chặt
    total = sum(
        _check_against_oracle(gen_market(seed, students=(2, 5), courses=(1, 4), sections=(1, 3)))[0]
        for seed in range(400)
    )
    assert total > 1000
    # (b) thị trường "rộng": gói 2–4 học phần, 2–3 lớp/HP → phần chọn lớp (nhánh-và-cận + phá hòa) thật sự phải tìm
    students = multi = ties = 0
    for seed in range(300):
        inp = gen_market(
            seed + 20000,
            students=(2, 4),
            courses=(2, 4),
            sections=(2, 3),
            capacity=(1, 3),
            dense=seed % 2 == 0,
            extras=False,
        )
        n, m, t = _check_against_oracle(inp)
        students, multi, ties = students + n, multi + m, ties + t
    assert students > 800 and multi > 400 and ties > 200, (students, multi, ties)


def test_t2_exact_on_gap_heavy_markets() -> None:
    """(c) kiểu "xấu nhất" thu nhỏ: 4–5 HP × 2–4 lớp, lịch rải đều + học cách tuần, LUÔN bật "hạn chế giờ trống" →
    thử sâu cận dưới giờ trống (`_stuck_gaps`) và phá hòa theo tiền tố hạng."""
    students = 0
    for seed in range(40):
        inp = gen_market(
            seed + 30000, students=(1, 3), courses=(4, 5), sections=(2, 4), capacity=(1, 3), dense=False, extras=False
        )
        for k, p in enumerate(inp["participants"]):
            p["prefs"] = {**p["prefs"], "minimizeGaps": True, "compactDays": k % 2 == 0}
        students += _check_against_oracle(inp)[0]
    assert students >= 60


def test_gap_bound_only_counts_holes_that_cannot_be_filled() -> None:
    """Phương án tối ưu đi QUA 1 trạng thái có lỗ 3 tiết (a1 + b1) rồi c1 lấp kín → phạt 0. Phương án b2 không tạo lỗ
    nên được thử trước và cho phạt 2. Cận dưới đúng của nhánh b1 = 0 (c1 phủ được cả 3 tiết) → vẫn đi tiếp; cận SAI
    (tính lỗ như chắc chắn còn = 3 > 2) sẽ cắt mất phương án tối ưu."""
    courses = [course("A", "SE3001", 1), course("B", "SE3002", 1), course("C", "SE3003", 1)]
    sections = [
        section("a1", "A", "SE3001-01", slot(2, 1, 2)),
        section("b1", "B", "SE3002-01", slot(2, 6, 7)),  # tạo lỗ tiết 3–5
        section("b2", "B", "SE3002-02", slot(2, 3, 4)),  # sát a1, không lỗ
        section("c1", "C", "SE3003-01", slot(2, 3, 5)),  # lấp kín lỗ (trùng b2)
        section("c2", "C", "SE3003-02", slot(2, 7, 8)),  # chỉ đi được với b2 (trùng b1) → 1-2, 3-4, 7-8: 2 tiết trống
    ]
    prefs: Prefs = {**PREFS_OFF, "minimizeGaps": True}
    r = run(student([("A", []), ("B", []), ("C", [])], prefs), courses, sections, {s["id"]: 5 for s in sections})
    assert [pk["sectionId"] for pk in r["picks"]] == ["a1", "b1", "c1"]
    assert r["penalty"] == 0 and r["truncated"] is False


# ---------------------------------------------------------------- T8: phá hòa công bố
def test_t8_tie_broken_by_more_seats_at_turn_then_by_code() -> None:
    courses = [course("c1", "SE3001")]
    # 2 lớp cùng mức phạt (sở thích tắt hết → phạt 0): A còn 1 chỗ, B còn 5 → chọn B (để lớp khan hiếm cho người sau)
    sections = [section("a", "c1", "SE3001-01", slot(2, 1, 3)), section("b", "c1", "SE3001-02", slot(3, 1, 3))]
    r = run(student([("c1", [])]), courses, sections, {"a": 1, "b": 5})
    assert r["picks"] == [{"courseId": "c1", "sectionId": "b"}]
    assert r["tie"] is True
    # bằng chỗ → mã lớp nhỏ hơn
    r = run(student([("c1", [])]), courses, sections, {"a": 5, "b": 5})
    assert r["picks"] == [{"courseId": "c1", "sectionId": "a"}]
    # sở thích PHÂN BIỆT được (tránh tiết 1–3 không áp dụng; trống Thứ 2) → chọn theo sở thích dù ít chỗ hơn
    prefs: Prefs = {**PREFS_OFF, "freeDay": 3}
    r = run(student([("c1", [])], prefs), courses, sections, {"a": 1, "b": 5})
    assert r["picks"] == [{"courseId": "c1", "sectionId": "a"}]
    assert r["tie"] is False


def test_t8_seat_tie_break_follows_priority_order() -> None:
    """Phá hòa so THEO THỨ TỰ ƯU TIÊN (HP 1 trước), không theo tổng chỗ: a1 (3 chỗ) hơn a2 (2 chỗ) ở HP ưu tiên 1 nên
    được chọn dù a1 buộc HP 2 lấy b1 (1 chỗ) — tổng 4 < 11 của (a2, b2). Lý do chọn quy tắc này: so tiền tố được nên
    nhánh-và-cận vẫn chính xác mà nhanh (đo ở TASKS T12.01: phá hòa bằng tổng chỗ làm bài xấu nhất chạy 46 s)."""
    courses = [course("c1", "SE3001"), course("c2", "SE3002")]
    sections = [
        section("a1", "c1", "SE3001-01", slot(2, 1, 3)),
        section("a2", "c1", "SE3001-02", slot(3, 1, 3)),
        section("b1", "c2", "SE3002-01", slot(4, 1, 3)),
        section("b2", "c2", "SE3002-02", slot(2, 2, 2)),  # trùng a1
    ]
    r = run(student([("c1", []), ("c2", [])]), courses, sections, {"a1": 3, "a2": 2, "b1": 1, "b2": 9})
    assert [pk["sectionId"] for pk in r["picks"]] == ["a1", "b1"]
    assert r["seats"] == 4 and r["tie"] is True


# ---------------------------------------------------------------- ca biên
def test_empty_wish_gives_empty_bundle() -> None:
    r = run(student([]), [course("c1", "SE3001")], [section("a", "c1", "SE3001-01", slot(2, 1, 3))], {"a": 3})
    assert r["picks"] == [] and r["unassigned"] == [] and r["truncated"] is False


def test_static_reasons_in_published_order() -> None:
    courses = [
        course("c1", "SE3001"),
        course("c2", "SE3002", prerequisites=[{"courseId": "p", "code": "SE1000", "name": "Nhập môn", "minScore": 4}]),
        course("c3", "SE3003"),
    ]
    sections = [
        section("a", "c1", "SE3001-01", slot(2, 1, 3), status="cancelled"),
        section("b", "c2", "SE3002-01", slot(3, 1, 3)),
        section("c", "c3", "SE3003-01", slot(4, 1, 3)),
    ]
    fixed = [{"sectionId": "fx", "courseId": "c3", "credits": 3, "schedule": [slot(6, 1, 3)]}]
    p = student([("c1", []), ("c2", []), ("c3", []), ("c9", []), ("c2", [])], fixed=fixed, scores={"p": 3.5})
    r = run(p, courses, sections, {"a": 5, "b": 5, "c": 5})
    codes = [(u["courseId"], u["code"]) for u in r["unassigned"]]
    assert codes == [
        ("c1", "CLASS_NOT_AVAILABLE"),  # lớp chấp nhận đều bị hủy
        ("c2", "PREREQUISITE_NOT_MET"),
        ("c3", "DUPLICATE_COURSE"),  # đã có lớp của HP này (luật 5)
        ("c9", "CLASS_NOT_AVAILABLE"),  # HP không mở lớp nào
        ("c2", "DUPLICATE_COURSE"),  # khai trùng HP trong nguyện vọng
    ]
    prereq = next(u for u in r["unassigned"] if u["code"] == "PREREQUISITE_NOT_MET")
    assert "SE1000" in prereq.get("message", "")


def test_reasons_at_turn_full_credits_conflict() -> None:
    courses = [
        course("c1", "SE3001", 4),
        course("c2", "SE3002", 4),
        course("c3", "SE3003", 2),
        course("c4", "SE3004", 2),
    ]
    sections = [
        section("a", "c1", "SE3001-01", slot(2, 1, 3)),
        section("b", "c2", "SE3002-01", slot(3, 1, 3)),
        section("c", "c3", "SE3003-01", slot(2, 2, 4)),  # luôn trùng c1
        section("d", "c4", "SE3004-01", slot(6, 1, 3)),  # trùng lớp đã đăng ký
    ]
    fixed = [{"sectionId": "fx", "courseId": "f", "credits": 1, "schedule": [slot(6, 2, 2)]}]
    p = student([("c1", []), ("c2", ["b"]), ("c3", []), ("c4", [])], fixed=fixed)
    r = run(p, courses, sections, {"a": 1, "b": 0, "c": 3, "d": 3}, max_credits=8)
    by = {u["courseId"]: u for u in r["unassigned"]}
    assert r["picks"] == [{"courseId": "c1", "sectionId": "a"}]
    assert by["c2"]["code"] == "CLASS_FULL"
    assert by["c3"]["code"] == "SCHEDULE_CONFLICT" and by["c3"].get("conflictCourseIds") == ["c1"]
    assert by["c4"]["code"] == "SCHEDULE_CONFLICT" and by["c4"].get("conflictFixed") is True
    assert r["seatsAtTurn"] == {"a": 1, "b": 0, "c": 3, "d": 3}
    # 1 HP đơn lẻ vượt tín chỉ
    r = run(student([("c1", [])]), courses, sections, {"a": 1}, max_credits=3)
    assert r["unassigned"] == [{"courseId": "c1", "code": "CREDIT_LIMIT_EXCEEDED"}]


def test_node_limit_truncates_but_stays_feasible() -> None:
    inp = gen_market(3, students=(1, 1), courses=(4, 4), sections=(3, 3), capacity=(5, 5), dense=False, extras=False)
    p = inp["participants"][0]
    p["courses"] = [{"courseId": c["id"], "sectionIds": []} for c in inp["courses"]]
    p["prefs"] = {"avoidEarly": True, "avoidEvening": True, "compactDays": True, "freeDay": 2, "minimizeGaps": True}
    market = build_market(inp["courses"], inp["sections"], 99)
    full = best_bundle(p, market, inp["remaining"])
    cut = best_bundle(p, market, inp["remaining"], node_limit=5)
    assert full["truncated"] is False and cut["truncated"] is True and cut["tie"] is None
    assert cut["explored"] <= 5
    by_id = {s["id"]: s for s in inp["sections"]}
    chosen = [by_id[pk["sectionId"]]["schedule"] for pk in cut["picks"]]
    from .market import sections_conflict

    assert not any(sections_conflict(a, b) for i, a in enumerate(chosen) for b in chosen[i + 1 :])
    assert cut["penalty"] >= full["penalty"]


def test_should_stop_callback_truncates_and_keeps_a_feasible_bundle() -> None:
    """Xem trước khi lưu có hạn giờ (P2: 300 ms) → hàm dừng được kiểm ở nút ĐẦU TIÊN rồi mỗi 256 nút."""
    inp = gen_market(5, students=(1, 1), courses=(4, 4), sections=(3, 3), capacity=(5, 5), dense=False, extras=False)
    p = inp["participants"][0]
    p["courses"] = [{"courseId": c["id"], "sectionIds": []} for c in inp["courses"]]
    calls: list[int] = []

    def stop() -> bool:
        calls.append(1)
        return True

    r = best_bundle(p, build_market(inp["courses"], inp["sections"], 99), inp["remaining"], should_stop=stop)
    assert calls and r["truncated"] is True and r["picks"]
