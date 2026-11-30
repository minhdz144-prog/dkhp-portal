"""Dữ liệu GHI của Phòng Đào tạo + giảng viên (T6.05) — Pydantic tương đương các Zod schema phía Next.

Zod vẫn chạy ở Server Action (thông báo lỗi từng ô cho form); đây là lớp kiểm tra THỨ 2 ở API — sai → 422
`VALIDATION` (câu chung). Giữ đúng ngữ nghĩa JS nơi có thể lệch:
- `trim()` của JS (bộ khoảng trắng khác `str.strip()` của Python) → `js_trim`;
- độ dài chuỗi của JS đếm theo UTF-16 (emoji = 2) → `_utf16_len`;
- `\\d` của JS chỉ là 0–9 (Python/Rust regex nhận cả chữ số Unicode) → luôn viết `[0-9]`.
"""

import re
import unicodedata
from collections.abc import Callable
from datetime import UTC, date, datetime
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, BeforeValidator, Field, StrictInt, model_validator

from app.domain.constants import MAX_PERIOD_PER_DAY, NEWS_CATEGORY_SLUGS
from app.domain.datetime_vn import parse_date_vn, parse_datetime_vn, to_vn
from app.domain.js import js_round, js_trim
from app.rules.schedule_conflict import slots_conflict

MAX_WEEK = 25
DATE = r"[0-9]{4}-[0-9]{2}-[0-9]{2}"
DATETIME = r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}"


def _utf16_len(s: str) -> int:
    return len(s.encode("utf-16-le")) // 2


def text(
    min_len: int = 0,
    max_len: int = 100_000,
    *,
    pattern: str | None = None,
    trim: bool = True,
    upper: bool = False,
    lower: bool = False,
) -> BeforeValidator:
    """Chuỗi kiểu Zod: `.trim()` → `.toUpperCase()/.toLowerCase()` → `.min/.max` (UTF-16) → `.regex` (toàn chuỗi)."""
    rx = re.compile(pattern) if pattern else None

    def run(value: object) -> str:
        if not isinstance(value, str):
            raise ValueError("phải là chuỗi")
        v = js_trim(value) if trim else value
        if upper:
            v = v.upper()
        if lower:
            v = v.lower()
        if not min_len <= _utf16_len(v) <= max_len:
            raise ValueError("độ dài không hợp lệ")
        if rx is not None and not rx.fullmatch(v):
            raise ValueError("sai định dạng")
        return v

    return BeforeValidator(run)


ObjectIdStr = Annotated[str, text(pattern=r"[a-fA-F0-9]{24}", trim=False)]


def _valid(parse: Callable[[str], object], value: str) -> str:
    parse(value)  # ngày không có thật (30/02) → ValueError → 422
    return value


DateStr = Annotated[str, text(pattern=DATE, trim=False), AfterValidator(lambda v: _valid(parse_date_vn, v))]
DateTimeStr = Annotated[str, text(pattern=DATETIME, trim=False), AfterValidator(lambda v: _valid(parse_datetime_vn, v))]


# ---------------------------------------------------------------- gói A: danh mục


class PrerequisiteInput(BaseModel):
    courseId: ObjectIdStr
    minScore: Annotated[float, Field(ge=0, le=10)]


class CourseInput(BaseModel):
    """`courseInputSchema`: mã tự viết hoa, 1–15 TC, tối đa 10 tiên quyết KHÔNG trùng."""

    code: Annotated[str, text(pattern=r"[A-Z]{2,4}[0-9]{3,5}", upper=True)]
    name: Annotated[str, text(3, 200)]
    credits: Annotated[int, Field(ge=1, le=15)]
    facultyId: ObjectIdStr | None
    description: Annotated[str, text(0, 2000)]
    prerequisites: Annotated[list[PrerequisiteInput], Field(max_length=10)]

    @model_validator(mode="after")
    def _unique_prerequisites(self) -> "CourseInput":
        ids = [p.courseId for p in self.prerequisites]
        if len(set(ids)) != len(ids):
            raise ValueError("Học phần tiên quyết bị trùng.")
        return self


MAX_TUITION_PER_CREDIT = 10_000_000  # 60 TC × 10 triệu = 600 triệu < trần 1 tỷ/giao dịch của VNPay


class SemesterInput(BaseModel):
    """`semesterInputSchema`: năm học liền nhau, kỳ 1/2/3, tín chỉ min ≤ max, bắt đầu < kết thúc.

    Gđ 14 (T14.01) — 2 ô học phí TÙY CHỌN. `tuitionPerCredit` có 3 trạng thái (đọc bằng `model_fields_set`): khóa VẮNG =
    GIỮ NGUYÊN giá cũ (form/tab cũ PUT không âm thầm xóa giá) · `null` = chưa công bố (xóa) · số nguyên = đặt.
    `StrictInt`: `int` mặc định của Pydantic nhận `"1000"`, `true` còn Zod thì không → lệch bộ ca dùng chung.
    """

    academicYear: Annotated[str, text(pattern=r"[0-9]{4}-[0-9]{4}")]
    term: Literal[1, 2, 3]
    name: Annotated[str, text(0, 100)]
    startDate: DateStr
    endDate: DateStr
    minCredits: Annotated[int, Field(ge=0, le=60)]
    maxCredits: Annotated[int, Field(ge=1, le=60)]
    isCurrent: bool
    tuitionPerCredit: Annotated[StrictInt, Field(ge=0, le=MAX_TUITION_PER_CREDIT)] | None = None
    tuitionDueDate: Literal[""] | DateStr = ""

    @model_validator(mode="after")
    def _check(self) -> "SemesterInput":
        if int(self.academicYear[5:]) != int(self.academicYear[:4]) + 1:
            raise ValueError("Năm sau phải lớn hơn năm trước đúng 1.")
        if self.minCredits > self.maxCredits:
            raise ValueError("Tín chỉ tối thiểu phải ≤ tín chỉ tối đa.")
        if not self.startDate < self.endDate:  # cùng định dạng → so sánh chuỗi như Zod
            raise ValueError("Ngày kết thúc phải sau ngày bắt đầu.")
        if self.tuitionDueDate and self.tuitionPerCredit is None:
            raise ValueError("Nhập đơn giá trước khi đặt hạn nộp học phí.")
        return self


class RegistrationPeriodInput(BaseModel):
    """`registrationPeriodInputSchema`: giờ VN dạng "2026-11-16T08:00"; hạn hủy "" = bằng thời điểm đóng."""

    semesterId: ObjectIdStr
    name: Annotated[str, text(3, 120)]
    openAt: DateTimeStr
    closeAt: DateTimeStr
    cancelDeadline: Literal[""] | DateTimeStr
    targetCohorts: Annotated[list[Annotated[int, Field(ge=2000, le=2100)]], Field(max_length=10)]
    targetMajorIds: Annotated[list[ObjectIdStr], Field(max_length=100)]

    @model_validator(mode="after")
    def _check(self) -> "RegistrationPeriodInput":
        if not self.openAt < self.closeAt:
            raise ValueError("Thời điểm đóng phải sau thời điểm mở.")
        if self.cancelDeadline != "" and self.cancelDeadline < self.openAt:
            raise ValueError("Hạn hủy không được trước thời điểm mở.")
        return self


class MajorUpdateInput(BaseModel):
    name: Annotated[str, text(3, 150)]
    nameEn: Annotated[str, text(0, 150)]
    facultyId: ObjectIdStr | None


# ---------------------------------------------------------------- gói B: lớp học phần


def _weeks(value: list[int]) -> list[int]:
    weeks = sorted(set(value))
    if not weeks or any(w < 1 or w > MAX_WEEK for w in weeks):
        raise ValueError(f"Tuần học trong khoảng 1–{MAX_WEEK}.")
    return weeks


Period = Annotated[int, Field(ge=1, le=MAX_PERIOD_PER_DAY)]


class ScheduleSlotInput(BaseModel):
    dayOfWeek: Annotated[int, Field(ge=2, le=8)]
    startPeriod: Period
    endPeriod: Period
    weeks: Annotated[list[int], AfterValidator(_weeks)]
    room: Annotated[str, text(0, 30)] = ""

    @model_validator(mode="after")
    def _order(self) -> "ScheduleSlotInput":
        if self.startPeriod > self.endPeriod:
            raise ValueError("Tiết bắt đầu phải ≤ tiết kết thúc.")
        return self


class ClassSectionInput(BaseModel):
    """`classSectionInputSchema`: các buổi của CÙNG lớp không trùng nhau (chính hàm của luật 3)."""

    semesterId: ObjectIdStr
    courseId: ObjectIdStr
    code: Annotated[str, text(pattern=r"[A-Z]{2,4}[0-9]{3,5}-[0-9]{2}", upper=True)]
    lecturerId: ObjectIdStr | None
    capacity: Annotated[int, Field(ge=1, le=500)]
    minToOpen: Annotated[int, Field(ge=0, le=500)] = 15
    schedule: Annotated[list[ScheduleSlotInput], Field(min_length=1, max_length=7)]

    @model_validator(mode="after")
    def _check(self) -> "ClassSectionInput":
        slots = [s.model_dump() for s in self.schedule]
        for i, a in enumerate(slots):
            for b in slots[i + 1 :]:
                if slots_conflict(a, b):  # type: ignore[arg-type]  # dict có đủ khóa của Slot
                    raise ValueError("Các buổi học của lớp trùng thời gian.")
        if self.minToOpen > self.capacity:
            raise ValueError("Sĩ số tối thiểu để mở lớp không được lớn hơn sĩ số tối đa.")
        return self


# ---------------------------------------------------------------- Gđ 13: hủy lớp học phần

CancelReason = Literal["below_min", "lecturer_unavailable", "room_unavailable", "other"]
NOTE_MAX = 200
# Ghi chú của PĐT đi THẲNG vào thông báo của SV/GV (red team RT13) → chặn ký tự ẩn / điều khiển: Cc (xuống dòng, tab),
# Cf (U+202E đảo chiều văn bản, U+200D nối, U+00AD, U+FEFF), Co (dùng riêng), Cn (chưa gán), Cs (nửa cặp UTF-16), Zl/Zp
# (U+2028/U+2029). ≡ `[\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Cs}\p{Zl}\p{Zp}]` của Zod — bộ ca dùng chung
# `backend/tests/fixtures/class-cancel-note-vectors.json`.
_HIDDEN = frozenset({"Cc", "Cf", "Co", "Cn", "Cs", "Zl", "Zp"})


def _cancel_note(value: object) -> str:
    """NFC (chuỗi trông giống nhau thì giống nhau) → cắt 2 đầu như `trim()` của JS → chặn ký tự ẩn → ≤ 200 (UTF-16)."""
    if not isinstance(value, str):
        raise ValueError("phải là chuỗi")
    v = js_trim(unicodedata.normalize("NFC", value))
    if any(unicodedata.category(ch) in _HIDDEN for ch in v):
        raise ValueError("ghi chú có ký tự không hợp lệ")
    if _utf16_len(v) > NOTE_MAX:
        raise ValueError("ghi chú quá dài")
    return v


class ClassCancelInput(BaseModel):
    """`classCancelInputSchema`: lý do chọn sẵn; "Lý do khác" bắt buộc ghi chú ≥ 5 ký tự. `confirmCode` = mã lớp PĐT
    gõ lại (lớp có SV); `expectedEnrolled` = sĩ số lúc PĐT xem → so trong CAS (đổi giữa chừng → PREVIEW_STALE)."""

    reason: CancelReason
    note: Annotated[str, BeforeValidator(_cancel_note)] = ""
    confirmCode: Annotated[str, text(0, 20, upper=True)] = ""
    expectedEnrolled: Annotated[int, Field(ge=0, le=500)]

    @model_validator(mode="after")
    def _note_for_other(self) -> "ClassCancelInput":
        if self.reason == "other" and _utf16_len(self.note) < 5:
            raise ValueError("Lý do khác cần ghi chú ít nhất 5 ký tự.")
        return self


# ---------------------------------------------------------------- gói C: tin + người dùng


class NewsInput(BaseModel):
    """`newsInputSchema`: nội dung là VĂN BẢN THƯỜNG — server chuyển sang HTML an toàn."""

    title: Annotated[str, text(10, 300)]
    tag: Annotated[str, text(0, 30)]
    category: Annotated[str, text(trim=False), AfterValidator(lambda v: _one_of(v, NEWS_CATEGORY_SLUGS))]
    excerpt: Annotated[str, text(0, 500)]
    content: Annotated[str, text(0, 20_000)]
    isPublished: bool


def _one_of(value: str, allowed: tuple[str, ...]) -> str:
    if value not in allowed:
        raise ValueError("giá trị không hợp lệ")
    return value


FullName = Annotated[str, text(4, 80)]
StudentStatus = Literal["dang-hoc", "bao-luu", "tot-nghiep", "thoi-hoc"]


def _birth_date(value: str) -> str:
    """Ngày sinh "YYYY-MM-DD" có thật, từ 1900 tới hôm nay (giờ VN). Lưu nguyên chuỗi — không giờ, không múi giờ."""
    d = date.fromisoformat(value)
    if not date(1900, 1, 1) <= d <= to_vn(datetime.now(UTC)).date():
        raise ValueError("ngày sinh không hợp lệ")
    return value


BirthDate = Annotated[str, text(pattern=DATE), AfterValidator(_birth_date)]
# Chỉ kiểm hình dạng; tên miền được phép do cấu hình (`EDU_EMAIL_DOMAINS`) — kiểm ở service
EmailText = Annotated[str, text(0, 254, pattern=r"|[^@\s]+@[^@\s]+\.[^@\s]+", lower=True)]


class StudentCreateInput(BaseModel):
    studentCode: Annotated[str, text(pattern=r"[0-9]{10}")]
    fullName: FullName
    majorId: ObjectIdStr
    cohort: Annotated[int, Field(ge=2000, le=2100)]
    className: Annotated[str, text(0, 20)]
    # T11.03 — tùy chọn ở API (frontend cũ chưa gửi trong lúc deploy; giao diện bắt buộc khi có tiền tố)
    dateOfBirth: BirthDate | None = None
    email: EmailText = ""


class ContactInput(BaseModel):
    """Hộp "Email & ngày sinh" của 1 SV/GV (tách khỏi form sửa hồ sơ — RT2). Email trống = trả về địa chỉ nội bộ."""

    email: EmailText = ""
    dateOfBirth: BirthDate | None = None


class StudentUpdateInput(BaseModel):
    fullName: FullName
    className: Annotated[str, text(0, 20)]
    status: StudentStatus


class LecturerUpdateInput(BaseModel):
    fullName: FullName
    facultyId: ObjectIdStr
    academicTitle: Annotated[str, text(0, 20)]


class LecturerCreateInput(LecturerUpdateInput):
    lecturerCode: Annotated[str, text(pattern=r"[a-z][a-z0-9]{2,19}", lower=True)]


# ---------------------------------------------------------------- gói D: điểm


def _one_decimal(value: float | None) -> float | None:
    """Thang 10, tối đa 1 chữ số thập phân (giống refine của Zod: |v·10 − round(v·10)| < 1e-9)."""
    if value is not None and abs(value * 10 - js_round(value * 10)) >= 1e-9:
        raise ValueError("Điểm làm tròn tối đa 1 chữ số thập phân.")
    return value


Score = Annotated[float | None, Field(ge=0, le=10), AfterValidator(_one_decimal)]


class GradeRowInput(BaseModel):
    studentId: ObjectIdStr
    attendance: Score
    midterm: Score
    final: Score


class GradeSheetInput(BaseModel):
    rows: Annotated[list[GradeRowInput], Field(max_length=500)]


class TuitionRefundInput(BaseModel):
    """`tuitionRefundSchema` (Gđ 14, P3): PĐT đánh dấu ĐÃ hoàn tay phần thừa. `expectedAmount` = số thừa PĐT đang xem
    (đổi →
    PREVIEW_STALE); ghi chú đi vào thông báo SV → cùng bộ lọc với ghi chú hủy lớp."""

    studentId: ObjectIdStr
    semesterId: ObjectIdStr
    expectedAmount: Annotated[StrictInt, Field(ge=1, le=1_000_000_000)]
    note: Annotated[str, BeforeValidator(_cancel_note)] = ""
