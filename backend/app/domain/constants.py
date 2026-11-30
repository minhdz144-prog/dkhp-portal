"""Hằng số nghiệp vụ — bản Python của `src/lib/{constants,academic,roles,news-categories}.ts`."""

import math
import re
from typing import Literal, TypedDict

from app.domain.js import js_number

# ---------------------------------------------------------------- constants.ts
DEFAULT_PASS_SCORE = 4
"""Điểm tổng kết tối thiểu (thang 10, điểm D) để học phần tiên quyết được tính là ĐẠT — luật 2."""


class PeriodTime(TypedDict):
    start: str
    end: str


# Giờ từng tiết theo bảng CHÍNH THỨC của NTTU — phần tử thứ i là tiết i + 1 (giờ Việt Nam).
PERIOD_TIMES: tuple[PeriodTime, ...] = (
    {"start": "07:00", "end": "07:50"},
    {"start": "07:50", "end": "08:40"},
    {"start": "08:40", "end": "09:30"},
    {"start": "09:40", "end": "10:30"},
    {"start": "10:30", "end": "11:20"},
    {"start": "11:20", "end": "12:10"},
    {"start": "13:00", "end": "13:50"},
    {"start": "13:50", "end": "14:40"},
    {"start": "14:40", "end": "15:30"},
    {"start": "15:40", "end": "16:30"},
    {"start": "16:30", "end": "17:20"},
    {"start": "17:20", "end": "18:10"},
    {"start": "18:15", "end": "19:05"},
    {"start": "19:05", "end": "19:55"},
    {"start": "20:05", "end": "20:55"},
    {"start": "20:55", "end": "21:45"},
)
MAX_PERIOD_PER_DAY = len(PERIOD_TIMES)


# ---------------------------------------------------------------- academic.ts
def semester_index_of(cohort: int, academic_year: str, term: int) -> int | None:
    """`semesterIndexOf`: học kỳ thứ mấy của khóa `cohort` tại năm học "2026-2027", kỳ `term` (hè = None)."""
    start_year = js_number(academic_year[:4])
    if not math.isfinite(start_year) or term == 3:
        return None
    index = (start_year - cohort) * 2 + term
    return int(index) if index >= 1 else None


def term_label_of(cohort: int, index: int) -> str:
    """`termLabelOf`: học kỳ thứ `index` của khóa → "HK2 2027–2028"."""
    year = cohort + math.floor((index - 1) / 2)
    term = int(math.fmod(index - 1, 2)) + 1  # `%` của JS giữ dấu số bị chia
    return f"HK{term} {year}–{year + 1}"


# ---------------------------------------------------------------- roles.ts
type Role = Literal["admin", "lecturer", "student"]
ROLES: tuple[Role, ...] = ("admin", "lecturer", "student")
ROLE_HOME: dict[Role, str] = {"admin": "/quan-tri", "lecturer": "/giang-vien", "student": "/sinh-vien"}
ROLE_LABEL: dict[Role, str] = {"admin": "Phòng Đào tạo", "lecturer": "Giảng viên", "student": "Sinh viên"}


def is_role(value: object) -> bool:
    return isinstance(value, str) and value in ROLES


def area_of_path(pathname: str) -> Role | None:
    for role in ROLES:
        home = ROLE_HOME[role]
        if pathname == home or pathname.startswith(f"{home}/"):
            return role
    return None


_CONTROL_CHARS = re.compile(r"[\x00-\x1f\x7f]")


def safe_redirect_path(next_path: str | None, role: Role) -> str:
    """Chống open redirect: chỉ đường dẫn nội bộ thuộc đúng khu vực của vai trò.

    Chặn cả ký tự điều khiển: trình duyệt bỏ tab/xuống dòng trong URL → "/\\t/evil.example" thành "//evil.example".
    """
    home = ROLE_HOME[role]
    if (
        not next_path
        or not next_path.startswith("/")
        or next_path.startswith("//")
        or "\\" in next_path
        or _CONTROL_CHARS.search(next_path)
    ):
        return home
    area = area_of_path(next_path.split("?")[0])
    if area is not None and area != role:
        return home
    return next_path


# ---------------------------------------------------------------- news-categories.ts
NEWS_CATEGORIES: tuple[tuple[str, str], ...] = (
    ("dao-tao", "Đào tạo"),
    ("lich-hoc-lich-thi", "Lịch học, lịch thi"),
    ("tan-sinh-vien", "Tân sinh viên"),
    ("hoc-phi", "Học phí"),
    ("hoc-vu", "Học vụ"),
    ("tot-nghiep", "Tốt nghiệp"),
    ("cong-tac-sinh-vien", "Công tác sinh viên"),
    ("tuyen-sinh", "Tuyển sinh"),
)
NEWS_CATEGORY_SLUGS: tuple[str, ...] = tuple(slug for slug, _ in NEWS_CATEGORIES)


def news_category_name(slug: str) -> str:
    return next((name for s, name in NEWS_CATEGORIES if s == slug), slug)
