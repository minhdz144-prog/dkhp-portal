"""Công cụ CHỈ ĐỌC — đếm lệnh gửi tới MongoDB bằng CommandListener: 0 lệnh ghi (kể cả `explain_registration` ở nhánh
công bằng, nơi `register_class` GHI vì gọi `fill_from_waitlist`)."""

from typing import Any

from pymongo import AsyncMongoClient, monitoring

from app.assistant.tools import ToolContext, run_tool
from app.core.config import settings
from tests.assistant.conftest import Scene

WRITE_COMMANDS = {"insert", "update", "delete", "findAndModify", "findandmodify", "create", "drop", "createIndexes"}


class Recorder(monitoring.CommandListener):
    def __init__(self) -> None:
        self.commands: list[str] = []

    def started(self, event: monitoring.CommandStartedEvent) -> None:
        self.commands.append(event.command_name)

    def succeeded(self, event: monitoring.CommandSucceededEvent) -> None:
        pass

    def failed(self, event: monitoring.CommandFailedEvent) -> None:
        pass


CALLS: list[tuple[str, dict[str, Any]]] = [
    ("get_timetable", {"week": "current"}),
    ("get_timetable", {"week": "next"}),
    ("get_grades", {"scope": "all"}),
    ("get_curriculum_progress", {}),
    ("get_registration_board", {}),
    ("search_news", {"query": "ZZT"}),
    ("get_guide", {"query": "danh sách chờ"}),
]


async def test_all_tools_issue_zero_writes(scene: Scene) -> None:
    rec = Recorder()
    client: AsyncMongoClient[Any] = AsyncMongoClient(settings.mongodb_uri, tz_aware=True, event_listeners=[rec])
    try:
        db = client[scene.world.db.name]
        ctx = ToolContext(db, scene.actor, scene.world.now)
        calls = [
            *CALLS,
            ("get_registration_board", {"course_code": scene.advanced["code"]}),
            ("explain_registration", {"class_code": scene.locked_section["code"]}),
            ("explain_registration", {"class_code": scene.advanced_section["code"]}),
            ("explain_registration", {"class_code": "QQ9999-01"}),
        ]
        for name, args in calls:
            out = await run_tool(name, args, ctx)
            assert out.error is None, (name, out.data)
        writes = [c for c in rec.commands if c in WRITE_COMMANDS]
        assert rec.commands, "listener không ghi nhận được lệnh nào"
        assert writes == []
    finally:
        await client.close()


async def test_explain_on_fairness_branch_issues_zero_writes(scene: Scene) -> None:
    """Review L8: lớp CÒN chỗ nhưng có người chờ — nhánh mà `register_class` GHI (`fill_from_waitlist`)."""
    from app.services import enrollment_service as svc

    w = scene.world
    first, waiting, asker = await w.students(3)
    course = await w.course(3)
    section = await w.section(course, 7, 4, 6, capacity=2)
    assert (await svc.register_class(w.db, first.actor, str(section["_id"]), w.now))["ok"]
    await w.db["waitlistentries"].insert_one(
        {
            "studentId": waiting.student_id,
            "userId": waiting.user_id,
            "classSectionId": section["_id"],
            "semesterId": w.semester_id,
            "courseId": course["_id"],
            "createdAt": w.now,
        }
    )
    rec = Recorder()
    client: AsyncMongoClient[Any] = AsyncMongoClient(settings.mongodb_uri, tz_aware=True, event_listeners=[rec])
    try:
        out = await run_tool(
            "explain_registration",
            {"class_code": section["code"]},
            ToolContext(client[w.db.name], asker.actor, w.now),
        )
        assert out.data["violations"][0]["code"] == "CLASS_FULL"
        assert [c for c in rec.commands if c in WRITE_COMMANDS] == []
    finally:
        await client.close()
