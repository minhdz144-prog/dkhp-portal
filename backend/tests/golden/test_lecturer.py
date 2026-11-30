"""Golden master gói C (giảng viên gv001 + danh sách lớp của PĐT): Python == TS, kể cả chặn IDOR (lớp GV khác → null).

`rosterToCsv` vẫn là hàm TS (định dạng tệp ở route handler) — golden của nó kiểm ở phía TS.
"""

from collections.abc import Awaitable, Callable
from datetime import datetime
from typing import Any

import pytest

from app.core.db import get_database
from app.schemas.auth import CurrentUser
from app.services import grade_service, profile_service, timetable_service
from tests.golden.compare import actor_of, assert_golden, load_golden, remap_args

pytestmark = [pytest.mark.golden, pytest.mark.seeded]

type Runner = Callable[[Any, CurrentUser, list[Any], datetime | None], Awaitable[Any]]

RUNNERS: dict[str, Runner] = {
    "getLecturerTimetable": lambda db, u, a, now: timetable_service.get_lecturer_timetable(db, u, now),  # type: ignore[arg-type]
    "listLecturerSections": lambda db, u, a, now: grade_service.list_lecturer_sections(db, u),
    "getSectionRoster": lambda db, u, a, now: grade_service.get_section_roster(db, u, a[0]),
    "getMyProfile": lambda db, u, a, now: profile_service.get_my_profile(db, u),
    "getSectionRosterForAdmin": lambda db, u, a, now: grade_service.get_section_roster_for_admin(db, u, a[0]),
}

CASES = [
    ("lecturer", "getLecturerTimetable", "gv001"),
    ("lecturer", "listLecturerSections", "gv001"),
    ("lecturer", "getSectionRoster-own", "gv001"),
    ("lecturer", "getSectionRoster-other", "gv001"),  # IDOR: lớp GV khác → None
    ("lecturer", "getMyProfile", "gv001"),
    ("admin", "getSectionRosterForAdmin", "phongdaotao"),
    ("admin", "getMyProfile", "phongdaotao"),
]


@pytest.mark.parametrize(("group", "name", "username"), CASES)
async def test_lecturer_matches_typescript(group: str, name: str, username: str) -> None:
    golden = load_golden(group, name)
    db: Any = get_database()
    actor = await actor_of(db, username)
    now = datetime.fromisoformat(golden["now"].replace("Z", "+00:00")) if golden["now"] else None
    out = await RUNNERS[golden["fn"]](db, actor, await remap_args(db, golden), now)
    await assert_golden(db, golden, out)
