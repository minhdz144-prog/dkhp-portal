"""Dịch 1–1 từ `tests/unit/enrollment-rules.test.ts` (49 ca): mỗi luật có ca hợp lệ, vi phạm, biên.

Kèm ca biên làm tròn mới (Python `round()` là banker's rounding — khác JS).
"""

from datetime import datetime
from typing import Any, cast

from app.domain.datetime_vn import parse_datetime_vn
from app.domain.grading import compute_final_score, round1
from app.rules import (
    EnrolledSection,
    PeriodInfo,
    RegistrationContext,
    SectionInfo,
    Slot,
    StudentInfo,
    build_best_scores,
    check_cancel_allowed,
    check_cancel_window,
    check_capacity,
    check_credit_limit,
    check_duplicate_course,
    check_prerequisites,
    check_schedule_conflict,
    credit_status,
    evaluate_registration,
    format_weeks,
    pick_open_period,
    seats_left,
    slots_conflict,
)

ALL_WEEKS = list(range(1, 16))


def at(value: str) -> datetime:
    """Giờ Việt Nam "2026-11-16T08:00:00"."""
    return parse_datetime_vn(value[:16]).replace(second=int(value[17:19]))


def slot(day: int, start: int, end: int, weeks: list[int] | None = None) -> Slot:
    return {"dayOfWeek": day, "startPeriod": start, "endPeriod": end, "weeks": weeks or ALL_WEEKS}


STUDENT: StudentInfo = {"id": "sv1", "cohort": 2023, "majorId": "ktpm", "status": "dang-hoc"}


def period(**over: Any) -> PeriodInfo:
    base: dict[str, Any] = {
        "id": "p1",
        "name": "Đợt 1",
        "openAt": at("2026-11-16T08:00:00"),
        "closeAt": at("2026-11-20T17:00:00"),
        "cancelDeadline": None,
        "targetCohorts": [],
        "targetMajorIds": [],
    }
    return cast(PeriodInfo, base | over)


def code_of(r: Any) -> str | None:
    return None if r.get("ok", False) or "id" in r else r["code"]


# ---------------------------------------------------------------- LUẬT 1


class TestRule1Window:
    def test_valid_inside_window(self) -> None:
        r = pick_open_period([period()], STUDENT, at("2026-11-17T10:00:00"))
        assert r.get("id") == "p1"

    def test_edge_exactly_open(self) -> None:
        assert "id" in pick_open_period([period()], STUDENT, at("2026-11-16T08:00:00"))

    def test_edge_exactly_close_is_closed(self) -> None:
        assert code_of(pick_open_period([period()], STUDENT, at("2026-11-20T17:00:00"))) == "PERIOD_CLOSED"

    def test_before_open_reports_vn_time(self) -> None:
        r = pick_open_period([period()], STUDENT, at("2026-11-16T07:59:59"))
        assert code_of(r) == "PERIOD_NOT_OPEN"
        assert "08:00 16/11/2026" in cast(dict[str, str], r)["message"]

    def test_no_period(self) -> None:
        assert code_of(pick_open_period([], STUDENT, at("2026-11-17T10:00:00"))) == "PERIOD_NOT_FOUND"

    def test_wrong_cohort(self) -> None:
        r = pick_open_period([period(targetCohorts=[2024, 2025])], STUDENT, at("2026-11-17T10:00:00"))
        assert code_of(r) == "NOT_ELIGIBLE"

    def test_wrong_major(self) -> None:
        r = pick_open_period([period(targetMajorIds=["cntt"])], STUDENT, at("2026-11-17T10:00:00"))
        assert code_of(r) == "NOT_ELIGIBLE"

    def test_reserved_student_not_allowed(self) -> None:
        student = cast(StudentInfo, {**STUDENT, "status": "bao-luu"})
        assert code_of(pick_open_period([period()], student, at("2026-11-17T10:00:00"))) == "NOT_ELIGIBLE"

    def test_multiple_periods_pick_own_cohort(self) -> None:
        periods = [period(id="k24", targetCohorts=[2024]), period(id="k23", targetCohorts=[2023])]
        assert pick_open_period(periods, STUDENT, at("2026-11-17T10:00:00")).get("id") == "k23"

    def test_period1_closed_period2_upcoming(self) -> None:
        periods = [
            period(id="d1"),
            period(id="d2", name="Đợt 2", openAt=at("2026-11-25T08:00:00"), closeAt=at("2026-11-27T17:00:00")),
        ]
        r = pick_open_period(periods, STUDENT, at("2026-11-22T10:00:00"))
        assert code_of(r) == "PERIOD_NOT_OPEN"
        assert "Đợt 2" in cast(dict[str, str], r)["message"]

    def test_cancel_window(self) -> None:
        p = period(cancelDeadline=at("2026-11-18T17:00:00"))
        assert check_cancel_window(p, at("2026-11-18T16:59:00"))["ok"] is True
        late = check_cancel_window(p, at("2026-11-18T17:00:00"))
        assert code_of(late) == "CANCEL_DEADLINE_PASSED"
        assert check_cancel_window(period(), at("2026-11-20T16:59:00"))["ok"] is True
        assert check_cancel_window(period(), at("2026-11-20T17:00:00"))["ok"] is False

    def test_cancel_multiple_periods(self) -> None:
        periods = [
            period(id="d1", cancelDeadline=at("2026-11-18T17:00:00")),
            period(id="d2", openAt=at("2026-11-21T08:00:00"), closeAt=at("2026-11-23T17:00:00")),
        ]
        assert check_cancel_allowed(periods, STUDENT, at("2026-11-22T09:00:00"))["ok"] is True
        assert code_of(check_cancel_allowed(periods, STUDENT, at("2026-11-19T09:00:00"))) == "CANCEL_DEADLINE_PASSED"

    def test_cancel_no_period_for_student(self) -> None:
        r = check_cancel_allowed([period(targetCohorts=[2025])], STUDENT, at("2026-11-17T09:00:00"))
        assert code_of(r) == "PERIOD_NOT_FOUND"


# ---------------------------------------------------------------- LUẬT 2

REQ: list[Any] = [{"courseId": "c1", "code": "IT1101", "name": "Nhập môn lập trình", "minScore": 4}]


class TestRule2Prerequisites:
    def test_no_prerequisite(self) -> None:
        assert check_prerequisites([], {})["ok"] is True

    def test_passed(self) -> None:
        assert check_prerequisites(REQ, {"c1": 7.5})["ok"] is True

    def test_edge_equal_threshold(self) -> None:
        assert check_prerequisites(REQ, {"c1": 4})["ok"] is True

    def test_below_threshold(self) -> None:
        r = check_prerequisites(REQ, {"c1": 3.9})
        assert code_of(r) == "PREREQUISITE_NOT_MET"
        assert "điểm 3.9" in cast(dict[str, str], r)["message"]

    def test_integer_score_formatted_like_js(self) -> None:
        # JS: `${3}` = "3" — Python str(3.0) = "3.0" sẽ lệch câu thông báo
        r = check_prerequisites(REQ, {"c1": 3.0})
        assert "điểm 3)" in cast(dict[str, str], r)["message"]

    def test_no_score_yet(self) -> None:
        msg = cast(dict[str, str], check_prerequisites(REQ, {}))["message"]
        assert "IT1101" in msg and "chưa có điểm" in msg

    def test_lists_all_missing(self) -> None:
        two = [*REQ, {"courseId": "c2", "code": "IT1102", "name": "CTDL", "minScore": 5}]
        msg = cast(dict[str, str], check_prerequisites(two, {"c2": 4.5}))["message"]
        assert msg.index("IT1101") < msg.index("IT1102")

    def test_best_score_across_attempts(self) -> None:
        best = build_best_scores(
            [
                {"courseId": "c1", "finalScore": 3},
                {"courseId": "c1", "finalScore": 6},
                {"courseId": "c1", "finalScore": None},
                {"courseId": "c2", "finalScore": None},
            ]
        )
        assert best["c1"] == 6
        assert "c2" not in best


# ---------------------------------------------------------------- LUẬT 3

ENROLLED3: list[Any] = [{"code": "IT2101-01", "courseName": "Cơ sở dữ liệu", "schedule": [slot(2, 1, 3)]}]


def target(schedule: list[Slot]) -> Any:
    return {"code": "IT2202-01", "courseName": "Mạng máy tính", "schedule": schedule}


class TestRule3Schedule:
    def test_different_day(self) -> None:
        assert check_schedule_conflict(target([slot(3, 1, 3)]), ENROLLED3)["ok"] is True

    def test_consecutive_periods(self) -> None:
        assert check_schedule_conflict(target([slot(2, 4, 6)]), ENROLLED3)["ok"] is True

    def test_edge_touch_one_period(self) -> None:
        assert check_schedule_conflict(target([slot(2, 3, 5)]), ENROLLED3)["ok"] is False

    def test_edge_nested(self) -> None:
        assert slots_conflict(slot(2, 2, 2), slot(2, 1, 3)) is True

    def test_alternating_weeks(self) -> None:
        odd = slot(2, 1, 3, [1, 3, 5, 7, 9, 11, 13, 15])
        even = slot(2, 1, 3, [2, 4, 6, 8, 10, 12, 14])
        assert slots_conflict(odd, even) is False

    def test_one_shared_week_exact_message(self) -> None:
        r = check_schedule_conflict(
            target([slot(2, 2, 4, [8, 9])]),
            [{"code": "IT2101-01", "courseName": "Cơ sở dữ liệu", "schedule": [slot(2, 1, 3, [1, 2, 3, 9])]}],
        )
        assert code_of(r) == "SCHEDULE_CONFLICT"
        expected = "Trùng lịch với lớp IT2101-01 (Cơ sở dữ liệu): Thứ 2, tiết 2–3, tuần 9."
        assert cast(dict[str, str], r)["message"] == expected

    def test_second_session_conflicts(self) -> None:
        r = check_schedule_conflict(target([slot(4, 7, 9), slot(2, 1, 2)]), ENROLLED3)
        assert "Thứ 2" in cast(dict[str, str], r)["message"]

    def test_nothing_enrolled(self) -> None:
        assert check_schedule_conflict(target([slot(2, 1, 3)]), [])["ok"] is True

    def test_sunday_label(self) -> None:
        other: Any = {"code": "X", "courseName": "Y", "schedule": [slot(8, 2, 3)]}
        r = check_schedule_conflict(target([slot(8, 1, 2)]), [other])
        assert "Chủ nhật" in cast(dict[str, str], r)["message"]

    def test_format_weeks(self) -> None:
        assert format_weeks([1, 2, 3, 5, 7, 8]) == "1–3, 5, 7–8"
        assert format_weeks([4]) == "4"


# ---------------------------------------------------------------- LUẬT 4

LIMITS: Any = {"minCredits": 14, "maxCredits": 25}


class TestRule4Credits:
    def test_below_max(self) -> None:
        assert check_credit_limit(18, 3, LIMITS)["ok"] is True

    def test_edge_equal_max(self) -> None:
        assert check_credit_limit(22, 3, LIMITS)["ok"] is True

    def test_exceed_by_one(self) -> None:
        r = check_credit_limit(23, 3, LIMITS)
        assert code_of(r) == "CREDIT_LIMIT_EXCEEDED"
        assert "23 + 3 = 26" in cast(dict[str, str], r)["message"]

    def test_first_course_below_min_only_warns(self) -> None:
        assert check_credit_limit(0, 3, LIMITS)["ok"] is True
        assert credit_status(3, LIMITS) == {"total": 3, "belowMin": True, "remaining": 22}
        assert credit_status(14, LIMITS)["belowMin"] is False


# ---------------------------------------------------------------- LUẬT 5

ENROLLED5: list[Any] = [{"classSectionId": "s1", "classCode": "IT2101-01", "courseId": "c1"}]


class TestRule5Duplicate:
    def test_other_course(self) -> None:
        r = check_duplicate_course({"classSectionId": "s9", "courseId": "c9", "courseCode": "IT9"}, ENROLLED5)
        assert r["ok"] is True

    def test_other_section_same_course(self) -> None:
        r = check_duplicate_course({"classSectionId": "s2", "courseId": "c1", "courseCode": "IT2101"}, ENROLLED5)
        assert code_of(r) == "DUPLICATE_COURSE"
        assert "IT2101-01" in cast(dict[str, str], r)["message"]

    def test_idempotent_same_section(self) -> None:
        r = check_duplicate_course({"classSectionId": "s1", "courseId": "c1", "courseCode": "IT2101"}, ENROLLED5)
        assert code_of(r) == "ALREADY_ENROLLED"


# ---------------------------------------------------------------- LUẬT 6


class TestRule6Capacity:
    def test_seat_available(self) -> None:
        assert check_capacity({"enrolledCount": 39, "capacity": 40})["ok"] is True
        assert seats_left({"enrolledCount": 39, "capacity": 40}) == 1

    def test_edge_exactly_full(self) -> None:
        assert code_of(check_capacity({"enrolledCount": 40, "capacity": 40})) == "CLASS_FULL"

    def test_overfull_data_never_negative(self) -> None:
        assert check_capacity({"enrolledCount": 41, "capacity": 40})["ok"] is False
        assert seats_left({"enrolledCount": 41, "capacity": 40}) == 0


# ---------------------------------------------------------------- TỔNG HỢP

SECTION: SectionInfo = {
    "id": "s2",
    "code": "IT2202-01",
    "courseId": "c2",
    "courseCode": "IT2202",
    "courseName": "Mạng máy tính",
    "credits": 3,
    "capacity": 40,
    "enrolledCount": 10,
    "status": "open",
    "schedule": [slot(2, 1, 3)],
}
ENROLLED_ONE: EnrolledSection = {
    "classSectionId": "s1",
    "classCode": "IT2101-01",
    "courseId": "c1",
    "courseName": "Cơ sở dữ liệu",
    "credits": 3,
    "schedule": [slot(3, 1, 3)],
}


def ctx(**over: Any) -> RegistrationContext:
    base: dict[str, Any] = {
        "section": SECTION,
        "prerequisites": [],
        "scores": {},
        "enrolled": [ENROLLED_ONE],
        "limits": LIMITS,
    }
    return cast(RegistrationContext, base | over)


def codes(c: RegistrationContext) -> list[str]:
    return [v["code"] for v in evaluate_registration(c)]


class TestEvaluateRegistration:
    def test_no_violation(self) -> None:
        assert evaluate_registration(ctx()) == []

    def test_all_violations_in_fixed_order(self) -> None:
        c = ctx(
            section={**SECTION, "enrolledCount": 40},
            prerequisites=[{"courseId": "c0", "code": "IT1101", "name": "NMLT", "minScore": 4}],
            enrolled=[{**ENROLLED_ONE, "schedule": [slot(2, 2, 2)], "credits": 23}],
        )
        assert codes(c) == ["PREREQUISITE_NOT_MET", "SCHEDULE_CONFLICT", "CREDIT_LIMIT_EXCEEDED", "CLASS_FULL"]

    def test_already_enrolled_only(self) -> None:
        c = ctx(enrolled=[{**ENROLLED_ONE, "classSectionId": "s2", "courseId": "c2", "schedule": SECTION["schedule"]}])
        assert codes(c) == ["ALREADY_ENROLLED"]

    def test_seat_held_skips_capacity_only(self) -> None:
        full = {**SECTION, "enrolledCount": 40}  # số đã gồm chính chỗ vừa giữ
        assert evaluate_registration(ctx(section=full, seatHeld=True)) == []
        assert codes(ctx(section=full)) == ["CLASS_FULL"]
        clash = ctx(section=full, seatHeld=True, enrolled=[{**ENROLLED_ONE, "schedule": [slot(2, 2, 2)]}])
        assert codes(clash) == ["SCHEDULE_CONFLICT"]

    def test_cancelled_section_first(self) -> None:
        assert codes(ctx(section={**SECTION, "status": "cancelled"}))[0] == "CLASS_NOT_AVAILABLE"


# ---------------------------------------------------------------- làm tròn (khác biệt Python ↔ JS)


class TestRoundingLikeJavascript:
    def test_half_rounds_up_not_bankers(self) -> None:
        # round(0.25, 1) của Python = 0.2 (banker's); JS Math.round → 0.3
        assert round1(0.25) == 0.3
        assert round1(0.05) == 0.1
        assert round1(0.15) == 0.2
        assert round1(8.45) == 8.5
        assert round1(7.25) == 7.3

    def test_final_score_boundary(self) -> None:
        # 8.4 × 10% + 8.5 × 30% + 8.45 × 60% = 8.46 → 8.5 → điểm A (lệch làm tròn = sai điểm chữ)
        score = compute_final_score({"attendance": 8.4, "midterm": 8.5, "final": 8.45})
        assert score == 8.5
