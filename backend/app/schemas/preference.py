"""Dữ liệu GHI của đợt nguyện vọng (Gđ 12) — lớp kiểm tra thứ 2 ở API (Zod vẫn chạy ở Server Action).

Khác schema cũ: `extra="forbid"` → trường lạ = 422 (không bỏ im lặng — scout mục A); giới hạn mảng theo đầu vào xấu nhất
đã đo ở T12.01 (≤ 10 học phần × ≤ 6 lớp chấp nhận: 304 SV 5,5 s, 0 bị cắt tìm kiếm).
"""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.schemas.admin import DateTimeStr, ObjectIdStr, text

MAX_COURSES = 10
MAX_SECTIONS_PER_COURSE = 6


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class PrefsInput(_Strict):
    """Sở thích lịch (cùng nghĩa T5.04). `freeDay` 2…8 (Chủ nhật = 8) hoặc null."""

    avoidEarly: bool
    avoidEvening: bool
    compactDays: bool
    freeDay: Annotated[int, Field(ge=2, le=8)] | None
    minimizeGaps: bool


class WishCourseInput(_Strict):
    courseId: ObjectIdStr
    # TẬP lớp chấp nhận (rỗng = "Lớp nào cũng được")
    sectionIds: Annotated[list[ObjectIdStr], Field(max_length=MAX_SECTIONS_PER_COURSE)]

    @model_validator(mode="after")
    def _unique(self) -> "WishCourseInput":
        if len({s.lower() for s in self.sectionIds}) != len(self.sectionIds):
            raise ValueError("Lớp chấp nhận bị trùng.")
        return self


class PreferenceInput(_Strict):
    """Nguyện vọng: học phần THEO THỨ TỰ ƯU TIÊN + sở thích lịch."""

    courses: Annotated[list[WishCourseInput], Field(min_length=1, max_length=MAX_COURSES)]
    prefs: PrefsInput

    @model_validator(mode="after")
    def _unique(self) -> "PreferenceInput":
        ids = [c.courseId.lower() for c in self.courses]
        if len(set(ids)) != len(ids):
            raise ValueError("Một học phần chỉ có 1 dòng trong nguyện vọng.")
        return self


class PreferencePeriodInput(_Strict):
    """Đợt nguyện vọng — giờ VN dạng "2026-11-16T08:00". Chỉ tạo cho học kỳ HIỆN TẠI (service kiểm)."""

    semesterId: ObjectIdStr
    name: Annotated[str, text(3, 120)]
    openAt: DateTimeStr
    closeAt: DateTimeStr
    targetCohorts: Annotated[list[Annotated[int, Field(ge=2000, le=2100)]], Field(max_length=10)]
    targetMajorIds: Annotated[list[ObjectIdStr], Field(max_length=100)]
    priority: Literal["none", "cohort"]
    maxCourses: Annotated[int, Field(ge=1, le=MAX_COURSES)]

    @model_validator(mode="after")
    def _check(self) -> "PreferencePeriodInput":
        if not self.openAt < self.closeAt:
            raise ValueError("Thời điểm đóng phải sau thời điểm mở.")
        return self


class DryRunInput(_Strict):
    runs: Annotated[int, Field(ge=1, le=20)]
