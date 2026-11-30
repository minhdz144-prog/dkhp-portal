"""Golden master gói B (sinh viên 2451010001): TKB, bảng điểm, tiến độ CTĐT, hồ sơ, thông báo — Python == TS."""

from collections.abc import Awaitable, Callable
from datetime import datetime
from typing import Any

import pytest

from app.core.db import get_database
from app.schemas.auth import CurrentUser
from app.services import notification_service, profile_service, timetable_service, transcript_service
from tests.golden.compare import GOLDEN_DIR, actor_of, assert_golden, load_golden

pytestmark = [pytest.mark.golden, pytest.mark.seeded]

type Runner = Callable[[Any, CurrentUser, list[Any], datetime | None], Awaitable[Any]]

RUNNERS: dict[str, Runner] = {
    "getStudentTimetable": lambda db, u, a, now: timetable_service.get_student_timetable(db, u, now),  # type: ignore[arg-type]
    "getTranscript": lambda db, u, a, now: transcript_service.get_transcript(db, u),
    "getCurriculumProgress": lambda db, u, a, now: transcript_service.get_curriculum_progress(db, u),
    "getMyProfile": lambda db, u, a, now: profile_service.get_my_profile(db, u),
    "listMyNotifications": lambda db, u, a, now: notification_service.list_my_notifications(db, u["id"], a[0]),
}

CASES = sorted(p.stem for p in (GOLDEN_DIR / "student").glob("*.json") if p.stem != "getRegistrationBoard")


@pytest.mark.parametrize("name", CASES)
async def test_student_matches_typescript(name: str) -> None:
    golden = load_golden("student", name)
    db: Any = get_database()
    actor = await actor_of(db, "2451010001")
    now = datetime.fromisoformat(golden["now"].replace("Z", "+00:00")) if golden["now"] else None
    out = await RUNNERS[golden["fn"]](db, actor, golden["args"], now)
    await assert_golden(db, golden, out)
