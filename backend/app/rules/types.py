"""Kiểu dữ liệu chung của các LUẬT ĐĂNG KÝ HỌC PHẦN (CLAUDE.md mục 6) — bản Python của `src/server/rules/types.ts`.

Nguyên tắc: mọi luật là HÀM THUẦN — chỉ nhận dữ liệu đã đọc sẵn (id dạng chuỗi, datetime UTC), không đụng DB,
không đọc đồng hồ hệ thống (`now` truyền vào). Kết quả có CÙNG dạng với bản TS (`{ok: True}` /
`{ok: False, code, message}`) → so khớp trực tiếp với bộ đối chiếu sinh từ TS.
"""

from datetime import datetime
from typing import Literal, NotRequired, TypedDict

from app.domain.datetime_vn import format_datetime_vn

type RuleViolationCode = Literal[
    "PERIOD_NOT_FOUND",
    "PERIOD_NOT_OPEN",
    "PERIOD_CLOSED",
    "NOT_ELIGIBLE",
    "CANCEL_DEADLINE_PASSED",
    "CLASS_NOT_AVAILABLE",
    "PREREQUISITE_NOT_MET",
    "SCHEDULE_CONFLICT",
    "CREDIT_LIMIT_EXCEEDED",
    "ALREADY_ENROLLED",
    "NOT_ENROLLED",
    "DUPLICATE_COURSE",
    "CLASS_FULL",
]


class RuleViolation(TypedDict):
    code: RuleViolationCode
    message: str


class RulePass(TypedDict):
    ok: Literal[True]


class RuleFail(TypedDict):
    ok: Literal[False]
    code: RuleViolationCode
    message: str


type RuleResult = RulePass | RuleFail


def pass_() -> RulePass:
    return {"ok": True}


def violate(code: RuleViolationCode, message: str) -> RuleFail:
    return {"ok": False, "code": code, "message": message}


class Slot(TypedDict):
    """Một buổi học: `dayOfWeek` 2 = Thứ 2 … 8 = Chủ nhật."""

    dayOfWeek: int
    startPeriod: int
    endPeriod: int
    weeks: list[int]


class SectionInfo(TypedDict):
    id: str
    code: str
    courseId: str
    courseCode: str
    courseName: str
    credits: int
    capacity: int
    enrolledCount: int
    status: Literal["open", "cancelled"]
    schedule: list[Slot]


class PeriodInfo(TypedDict):
    id: str
    name: str
    openAt: datetime
    closeAt: datetime
    cancelDeadline: datetime | None
    targetCohorts: list[int]
    targetMajorIds: list[str]


class StudentInfo(TypedDict):
    id: str
    cohort: int
    majorId: str
    status: str
    # không dùng trong luật — để service truyền kèm khi cần
    fullName: NotRequired[str]


def format_date_time_vn(d: datetime) -> str:
    """ "08:00 16/11/2026" (giờ Việt Nam) cho thông báo lỗi."""
    return format_datetime_vn(d)


def day_label(day_of_week: int) -> str:
    """ "Thứ 2" … "Thứ 7", "Chủ nhật"."""
    return "Chủ nhật" if day_of_week == 8 else f"Thứ {day_of_week}"
