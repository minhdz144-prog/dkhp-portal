"""LUẬT 1 — Chỉ đăng ký trong thời gian mở đợt, và chỉ khi sinh viên thuộc đối tượng của đợt.

Khoảng thời gian là nửa mở [openAt, closeAt): đúng `closeAt` là đã đóng. (Bản TS: `registration-window.ts`.)
"""

from collections.abc import Sequence
from datetime import datetime

from app.rules.types import (
    PeriodInfo,
    RuleFail,
    RuleResult,
    StudentInfo,
    format_date_time_vn,
    pass_,
    violate,
)


def is_student_eligible(period: PeriodInfo, student: StudentInfo) -> bool:
    cohort_ok = len(period["targetCohorts"]) == 0 or student["cohort"] in period["targetCohorts"]
    major_ok = len(period["targetMajorIds"]) == 0 or student["majorId"] in period["targetMajorIds"]
    return cohort_ok and major_ok


def pick_open_period(periods: Sequence[PeriodInfo], student: StudentInfo, now: datetime) -> PeriodInfo | RuleFail:
    """`pickOpenPeriod`: đợt đang mở áp dụng cho sinh viên, hoặc lý do CỤ THỂ nhất
    (chưa đến giờ mở > không thuộc đối tượng > đã đóng)."""
    if student["status"] != "dang-hoc":
        return violate("NOT_ELIGIBLE", "Chỉ sinh viên đang học mới được đăng ký học phần.")
    if len(periods) == 0:
        return violate("PERIOD_NOT_FOUND", "Học kỳ này chưa có đợt đăng ký học phần.")

    eligible = [p for p in periods if is_student_eligible(p, student)]
    opened = next((p for p in eligible if p["openAt"] <= now < p["closeAt"]), None)
    if opened is not None:
        return opened

    upcoming = sorted((p for p in eligible if now < p["openAt"]), key=lambda p: p["openAt"])
    if upcoming:
        nxt = upcoming[0]
        return violate(
            "PERIOD_NOT_OPEN",
            f"Chưa đến thời gian đăng ký. {nxt['name']} mở lúc {format_date_time_vn(nxt['openAt'])}.",
        )
    if len(eligible) == 0:
        return violate("NOT_ELIGIBLE", "Bạn không thuộc đối tượng của đợt đăng ký đang mở (khóa/ngành).")
    return violate("PERIOD_CLOSED", "Đợt đăng ký học phần đã kết thúc.")


def check_cancel_window(period: PeriodInfo, now: datetime) -> RuleResult:
    """Hạn hủy: `cancelDeadline` (nếu có), mặc định bằng `closeAt`. Đúng hạn là hết hạn."""
    deadline = period["cancelDeadline"] or period["closeAt"]
    if now < period["openAt"]:
        return violate("PERIOD_NOT_OPEN", "Đợt đăng ký chưa mở.")
    if now >= deadline:
        return violate("CANCEL_DEADLINE_PASSED", f"Đã hết hạn hủy đăng ký (hạn chót {format_date_time_vn(deadline)}).")
    return pass_()


def check_cancel_allowed(periods: Sequence[PeriodInfo], student: StudentInfo, now: datetime) -> RuleResult:
    """Hủy được khi CÓ ÍT NHẤT 1 đợt (áp dụng cho SV) đang trong hạn hủy."""
    eligible = [p for p in periods if is_student_eligible(p, student)]
    if len(eligible) == 0:
        return violate("PERIOD_NOT_FOUND", "Không có đợt đăng ký nào cho phép hủy học phần.")
    if any(check_cancel_window(p, now)["ok"] for p in eligible):
        return pass_()
    # sắp xếp giảm dần ổn định (giống comparator b - a của JS)
    started = sorted((p for p in eligible if p["openAt"] <= now), key=lambda p: p["openAt"], reverse=True)
    return check_cancel_window(started[0] if started else eligible[0], now)
