"""Golden master gói D (Phòng Đào tạo — các trang ĐỌC): Python == TS trên dữ liệu demo."""

from collections.abc import Awaitable, Callable
from datetime import UTC, datetime
from typing import Any

import pytest
from bson import ObjectId

from app.core.db import get_database
from app.schemas.common import to_object_id
from app.services import (
    catalog_admin_service,
    class_section_service,
    course_service,
    dashboard_service,
    news_admin_service,
    registration_period_service,
    semester_service,
    user_admin_service,
)
from tests.golden.compare import GOLDEN_DIR, assert_golden, golden_now, load_golden, remap_args

pytestmark = [pytest.mark.golden, pytest.mark.seeded]

type Runner = Callable[[Any, list[Any], datetime | None], Awaitable[Any]]


def _page(a: list[Any]) -> tuple[str, int, int]:
    return a[0].get("q", ""), a[0]["page"], a[0]["pageSize"]


RUNNERS: dict[str, Runner] = {
    "getDashboard": lambda db, a, now: dashboard_service.get_dashboard(db),
    "listAuditLogs": lambda db, a, now: dashboard_service.list_audit_logs(
        db, a[0]["group"], a[0]["page"], a[0]["pageSize"]
    ),
    "listCourses": lambda db, a, now: course_service.list_courses(db, *_page(a)),
    "listCourseOptions": lambda db, a, now: course_service.list_course_options(db),
    "listFacultyOptions": lambda db, a, now: course_service.list_faculty_options(db),
    "listSemesters": lambda db, a, now: semester_service.list_semesters(db, *_page(a)),
    "listSemesterOptions": lambda db, a, now: semester_service.list_semester_options(db),
    "listRegistrationPeriods": lambda db, a, now: registration_period_service.list_registration_periods(
        db,
        to_object_id(a[0].get("semesterId")),
        a[0]["page"],
        a[0]["pageSize"],
        now or datetime.now(UTC),
    ),
    "listMajorOptions": lambda db, a, now: registration_period_service.list_major_options(db),
    "resolveSemesterId": lambda db, a, now: class_section_service.resolve_semester_id(db, a[0] if a else None),
    "listClassSections": lambda db, a, now: class_section_service.list_class_sections(
        db,
        ObjectId(a[0]["semesterId"]),
        *_page(a),
    ),
    "listLecturerOptions": lambda db, a, now: class_section_service.list_lecturer_options(db),
    "listStudents": lambda db, a, now: user_admin_service.list_students(db, a[0], a[1], a[2]),
    "listLecturers": lambda db, a, now: user_admin_service.list_lecturers(db, a[0], a[1], a[2]),
    "listMajorAndFacultyOptions": lambda db, a, now: user_admin_service.list_major_and_faculty_options(db),
    "getCatalog": lambda db, a, now: catalog_admin_service.get_catalog(db, a[0]),
    "listCurricula": lambda db, a, now: catalog_admin_service.list_curricula(db),
    "listAdminNews": lambda db, a, now: news_admin_service.list_admin_news(
        db, a[0]["q"], a[0].get("category"), a[0]["page"], a[0]["pageSize"]
    ),
}

# getSectionRosterForAdmin, getMyProfile: ở test_lecturer.py; rosterToCsv: hàm định dạng TS (route handler)
SKIP = {"getSectionRosterForAdmin", "getMyProfile", "rosterToCsv"}
CASES = sorted(p.stem for p in (GOLDEN_DIR / "admin").glob("*.json") if p.stem not in SKIP)


@pytest.mark.parametrize("name", CASES)
async def test_admin_matches_typescript(name: str) -> None:
    golden = load_golden("admin", name)
    db: Any = get_database()
    items = golden["output"].get("items") if isinstance(golden["output"], dict) else None
    open_at = items[0].get("openAt") if golden["fn"] == "listRegistrationPeriods" and items else None
    now = await golden_now(db, golden, open_at)
    out = await RUNNERS[golden["fn"]](db, await remap_args(db, golden), now)
    await assert_golden(db, golden, out, ignore=(("items", "*", "openAt"),))
