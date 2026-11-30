"""LUẬT ĐĂNG KÝ HỌC PHẦN (CLAUDE.md mục 6) — hàm thuần, bản Python của `src/server/rules/index.ts`.

Bản TS vẫn chạy ở trình duyệt (xem trước vi phạm, xếp TKB); bản này là nơi QUYẾT ĐỊNH ở máy chủ.
Hai bản được giữ đồng bộ bằng bộ đối chiếu `backend/tests/fixtures/parity` (`npm run parity`).
"""

from collections.abc import Sequence
from typing import NotRequired, TypedDict

from app.rules.limits import (
    CLASS_FULL_MESSAGE,
    CreditLimits,
    CreditStatus,
    check_capacity,
    check_credit_limit,
    check_duplicate_course,
    credit_status,
    seats_left,
)
from app.rules.prerequisites import (
    BestScores,
    PrerequisiteRequirement,
    build_best_scores,
    check_prerequisites,
)
from app.rules.registration_window import (
    check_cancel_allowed,
    check_cancel_window,
    is_student_eligible,
    pick_open_period,
)
from app.rules.schedule_conflict import (
    ScheduledSection,
    check_schedule_conflict,
    find_schedule_conflict,
    format_overlap_periods,
    format_weeks,
    periods_overlap,
    shared_weeks,
    slots_conflict,
)
from app.rules.types import (
    PeriodInfo,
    RuleFail,
    RuleResult,
    RuleViolation,
    SectionInfo,
    Slot,
    StudentInfo,
    day_label,
    format_date_time_vn,
    violate,
)

__all__ = [
    "CLASS_FULL_MESSAGE",
    "BestScores",
    "CreditLimits",
    "CreditStatus",
    "EnrolledSection",
    "PeriodInfo",
    "PrerequisiteRequirement",
    "RegistrationContext",
    "RuleFail",
    "RuleResult",
    "RuleViolation",
    "SectionInfo",
    "Slot",
    "StudentInfo",
    "build_best_scores",
    "check_cancel_allowed",
    "check_cancel_window",
    "check_capacity",
    "check_credit_limit",
    "check_duplicate_course",
    "check_prerequisites",
    "check_schedule_conflict",
    "credit_status",
    "day_label",
    "evaluate_registration",
    "find_schedule_conflict",
    "format_date_time_vn",
    "format_overlap_periods",
    "format_weeks",
    "is_student_eligible",
    "periods_overlap",
    "pick_open_period",
    "seats_left",
    "shared_weeks",
    "slots_conflict",
]


class EnrolledSection(TypedDict):
    """Một lớp sinh viên ĐÃ đăng ký trong học kỳ."""

    classSectionId: str
    classCode: str
    courseId: str
    courseName: str
    credits: int
    schedule: list[Slot]


class RegistrationContext(TypedDict):
    section: SectionInfo
    prerequisites: Sequence[PrerequisiteRequirement]
    scores: BestScores
    enrolled: Sequence[EnrolledSection]
    limits: CreditLimits
    # Chỗ đã được GIỮ bằng cập nhật nguyên tử trước transaction (T3.07) → không xét lại luật 6
    seatHeld: NotRequired[bool]


def evaluate_registration(ctx: RegistrationContext) -> list[RuleViolation]:
    """`evaluateRegistration`: chạy luật 2–6 cho 1 lớp, trả TẤT CẢ vi phạm theo thứ tự cố định
    (lớp còn mở → đã đăng ký/trùng học phần → tiên quyết → trùng lịch → tín chỉ → sĩ số).

    Luật 1 (thời gian đợt) xét riêng bằng `pick_open_period` vì service cần biết đợt nào đang áp dụng.
    """
    section = ctx["section"]
    results: list[RuleResult] = []

    if section["status"] != "open":
        results.append(violate("CLASS_NOT_AVAILABLE", f"Lớp {section['code']} đã bị hủy, không nhận đăng ký."))

    duplicate = check_duplicate_course(
        {"classSectionId": section["id"], "courseId": section["courseId"], "courseCode": section["courseCode"]},
        [
            {"classSectionId": e["classSectionId"], "classCode": e["classCode"], "courseId": e["courseId"]}
            for e in ctx["enrolled"]
        ],
    )
    results.append(duplicate)
    # Đã đăng ký đúng lớp này → các luật còn lại vô nghĩa (sẽ báo "trùng lịch với chính nó")
    if duplicate["ok"] is False and duplicate["code"] == "ALREADY_ENROLLED":
        return _to_violations(results)

    results.append(check_prerequisites(ctx["prerequisites"], ctx["scores"]))
    enrolled_schedules: list[ScheduledSection] = [
        {"code": e["classCode"], "courseName": e["courseName"], "schedule": e["schedule"]} for e in ctx["enrolled"]
    ]
    results.append(
        check_schedule_conflict(
            {"code": section["code"], "courseName": section["courseName"], "schedule": section["schedule"]},
            enrolled_schedules,
        )
    )
    current_credits = sum(e["credits"] for e in ctx["enrolled"])
    results.append(check_credit_limit(current_credits, section["credits"], ctx["limits"]))
    if not ctx.get("seatHeld", False):
        results.append(check_capacity(section))

    return _to_violations(results)


def _to_violations(results: Sequence[RuleResult]) -> list[RuleViolation]:
    return [{"code": r["code"], "message": r["message"]} for r in results if r["ok"] is False]
