"""Kiểu dữ liệu của phân bổ nguyện vọng (Gđ 12). Tên trường camelCase như mọi đầu ra API (đi thẳng ra JSON / vào DB)."""

from typing import Literal, NotRequired, TypedDict

from app.rules.prerequisites import PrerequisiteRequirement
from app.rules.types import Slot

type Priority = Literal["none", "cohort"]
"""`cohort` = ưu tiên khóa cũ (năm cuối xếp trước — tiền lệ Wharton, NYU Stern, Mannheim); `none` = cả đợt 1 nhóm."""

type UnassignedCode = Literal[
    "CLASS_NOT_AVAILABLE",  # học phần không có lớp chấp nhận nào đang mở
    "DUPLICATE_COURSE",  # đã có lớp của học phần này (luật 5) / khai trùng học phần
    "PREREQUISITE_NOT_MET",  # luật 2
    "CLASS_FULL",  # mọi lớp chấp nhận hết chỗ TẠI LƯỢT
    "CREDIT_LIMIT_EXCEEDED",  # luật 4 (tính cả học phần ưu tiên cao hơn đã nhận)
    "SCHEDULE_CONFLICT",  # luật 3: không xếp được cùng học phần ưu tiên cao hơn / lớp đã đăng ký
    "SEARCH_LIMIT",  # chạm giới hạn nút tìm kiếm (đếm + báo cáo; không xảy ra với đầu vào hợp lệ thực tế)
]


class Prefs(TypedDict):
    """Sở thích lịch (cùng nghĩa `SchedulePreferences` của T5.04, bỏ `allowFull` — phân bổ không xếp lớp đầy)."""

    avoidEarly: bool
    avoidEvening: bool
    compactDays: bool
    freeDay: int | None
    minimizeGaps: bool


class TimetableStats(TypedDict):
    days: int
    early: int
    evening: int
    gaps: int
    freeDays: list[int]


class TimetableScore(TypedDict):
    penalty: int
    stats: TimetableStats
    reasons: list[str]


class OfferedCourse(TypedDict):
    id: str
    code: str
    credits: int
    prerequisites: list[PrerequisiteRequirement]


class SectionRef(TypedDict):
    """Tối thiểu để xếp lịch 1 lớp (mọi kiểu lớp có các trường này đều dùng được)."""

    id: str
    code: str
    schedule: list[Slot]


class OfferedSection(TypedDict):
    id: str
    code: str
    courseId: str
    status: str
    schedule: list[Slot]


class WishCourse(TypedDict):
    courseId: str
    sectionIds: list[str]
    """Lớp chấp nhận — TẬP (rỗng = "Lớp nào cũng được")."""


class FixedSection(TypedDict):
    """Lớp SV ĐÃ đăng ký trong học kỳ (từ đợt trước) — cố định, không đổi."""

    sectionId: str
    courseId: str
    credits: int
    schedule: list[Slot]


class Participant(TypedDict):
    studentId: str
    cohort: int
    receipt: str
    courses: list[WishCourse]
    """Thứ tự ƯU TIÊN (phần tử đầu quan trọng nhất)."""
    prefs: Prefs
    fixed: list[FixedSection]
    scores: dict[str, float]
    """courseId → điểm tổng kết cao nhất (luật 2)."""


class AllocationInput(TypedDict):
    seed: str
    priority: Priority
    maxCredits: int
    courses: list[OfferedCourse]
    sections: list[OfferedSection]
    remaining: dict[str, int]
    """sectionId → chỗ còn LÚC TÍNH (lớp có người trong hàng chờ = 0: chỗ thuộc về hàng chờ — luật công bằng T5.05)."""
    participants: list[Participant]


class Ordered(TypedDict):
    participant: Participant
    tier: int
    token: str


class Market(TypedDict):
    courses: dict[str, OfferedCourse]
    open: dict[str, list[OfferedSection]]
    """courseId → lớp ĐANG MỞ, sắp theo (mã, id)."""
    maxCredits: int


class Pick(TypedDict):
    courseId: str
    sectionId: str


class Unassigned(TypedDict):
    courseId: str
    code: UnassignedCode
    message: NotRequired[str]
    """Chỉ `PREREQUISITE_NOT_MET`: câu của luật 2 (để hiển thị — KHÔNG thuộc mã kết quả)."""
    conflictCourseIds: NotRequired[list[str]]
    """Chỉ `SCHEDULE_CONFLICT`: học phần ưu tiên cao hơn đã nhận mà MỌI lớp của nó trùng MỌI lớp của học phần này."""
    conflictFixed: NotRequired[bool]
    """Chỉ `SCHEDULE_CONFLICT`: mọi lớp còn chỗ đều trùng lớp đã đăng ký."""


class SectionsResult(TypedDict):
    sectionIds: list[str] | None
    """Theo thứ tự học phần truyền vào; None = không có phương án (hoặc chưa tìm thấy trước khi hết giới hạn)."""
    penalty: int
    seats: int
    explored: int
    truncated: bool


class BundleResult(TypedDict):
    picks: list[Pick]
    """Theo thứ tự nguyện vọng."""
    unassigned: list[Unassigned]
    """Theo thứ tự nguyện vọng — mỗi học phần không nhận 1 dòng."""
    penalty: int
    seats: int
    seatsAtTurn: dict[str, int]
    """sectionId → chỗ còn TẠI LƯỢT (trước khi trừ lựa chọn của chính SV)
    cho MỌI lớp chấp nhận đang mở của nguyện vọng."""
    explored: int
    truncated: bool
    tie: bool | None
    """Có phương án KHÁC cùng mức phạt tối ưu (quy tắc phá hòa công bố quyết định); None = không xét / chưa biết."""


class StudentResult(TypedDict):
    studentId: str
    position: int
    tier: int
    token: str
    picks: list[Pick]
    unassigned: list[Unassigned]
    seatsAtTurn: dict[str, int]
    penalty: int
    explored: int
    truncated: bool
    tie: bool | None


class AllocationStats(TypedDict):
    participants: int
    picks: int
    unassignedByCode: dict[str, int]
    truncated: int
    studentsWithTies: int
    tieUnknown: int
    explored: int


class AllocationOutput(TypedDict):
    results: list[StudentResult]
    stats: AllocationStats
    digest: str
    remaining: dict[str, int]


class Spread(TypedDict):
    avg: float
    min: int
    max: int


class CourseDemand(TypedDict):
    courseId: str
    wanted: int
    seats: int
    received: Spread
    unassigned: dict[str, Spread]


class SectionFill(TypedDict):
    sectionId: str
    seats: int
    filled: Spread


class DemandReport(TypedDict):
    """Chạy thử: CHỈ số tổng hợp theo học phần/lớp — không có dữ liệu từng SV (không mã SV, mã lượt, biên nhận)."""

    requested: int
    runs: int
    participants: int
    courses: list[CourseDemand]
    sections: list[SectionFill]
    truncated: Spread
