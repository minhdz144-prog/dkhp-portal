"""Hợp đồng 7 công cụ CHỈ ĐỌC: khai báo cho model, tham số chặt, số dẫn xuất tính bằng code, kích thước giới hạn."""

import json
import re
from typing import Any

import pytest
from bson import ObjectId

from app.assistant.tools import TOOL_DECLARATIONS, ToolContext, run_tool
from tests.assistant.conftest import DAY, Scene
from tests.support.world import World

NAMES = {
    "get_timetable",
    "get_grades",
    "get_curriculum_progress",
    "get_registration_board",
    "explain_registration",
    "search_news",
    "get_guide",
}
GEMINI_TYPES = {"string", "integer", "number", "boolean", "array"}


def ctx(scene: Scene, now: Any = None) -> ToolContext:
    return ToolContext(scene.world.db, scene.actor, now or scene.world.now)


def test_seven_flat_declarations_without_user_ids() -> None:
    assert {d["name"] for d in TOOL_DECLARATIONS} == NAMES
    for d in TOOL_DECLARATIONS:
        assert re.fullmatch(r"[a-z_]+", d["name"]) and d["description"]
        params = d["parameters"]
        assert params["type"] == "object"
        for key, prop in params.get("properties", {}).items():
            # Không có tham số định danh người dùng: SV luôn là SV của PHIÊN (chống IDOR qua tiêm lệnh)
            assert not re.search(r"student|user|(^|_)id$|Id$", key, re.I), key
            assert prop["type"] in GEMINI_TYPES, key
            assert "anyOf" not in prop and "oneOf" not in prop
        assert set(params.get("required", [])) <= set(params.get("properties", {}))


class ExplodingDb:
    def __getitem__(self, _name: str) -> Any:
        raise AssertionError("tham số sai mà vẫn truy vấn DB")

    def __getattr__(self, _name: str) -> Any:
        raise AssertionError("tham số sai mà vẫn truy vấn DB")


@pytest.mark.parametrize(
    ("name", "args"),
    [
        ("get_grades", {"studentId": "65a000000000000000000000"}),
        ("get_grades", {"scope": "moi-nguoi"}),
        ("get_timetable", {"week": "last"}),
        ("explain_registration", {"class_code": "SE4999"}),
        ("explain_registration", {"class_code": "SE4999-01", "user_id": "x"}),
        ("explain_registration", {}),
        ("get_registration_board", {"course_code": "SE4999-01; drop"}),
        ("search_news", {"query": "x" * 101}),
        ("get_curriculum_progress", {"cohort": 2020}),
    ],
)
async def test_bad_arguments_never_touch_db(name: str, args: dict[str, Any]) -> None:
    actor = {"id": str(ObjectId()), "name": "x", "username": "x", "role": "student"}
    out = await run_tool(name, args, ToolContext(ExplodingDb(), actor, None))  # type: ignore[arg-type]
    assert out.error == "invalid_arguments"
    assert out.data == {"error": "invalid_arguments"}
    assert out.card is None and out.facts == set()


async def test_unknown_tool() -> None:
    actor = {"id": str(ObjectId()), "name": "x", "username": "x", "role": "student"}
    out = await run_tool("register_class", {}, ToolContext(ExplodingDb(), actor, None))  # type: ignore[arg-type]
    assert out.error == "unknown_tool"


async def test_codes_are_normalised_to_upper_case(scene: Scene) -> None:
    out = await run_tool("explain_registration", {"class_code": scene.locked_section["code"].lower()}, ctx(scene))
    assert out.error is None and out.data["found"] is True


async def test_curriculum_remaining_credits_computed_by_code(scene: Scene) -> None:
    out = await run_tool("get_curriculum_progress", {}, ctx(scene))
    d = out.data
    assert (d["totalCredits"], d["earnedCredits"], d["remainingCredits"]) == (30, 3, 27)
    codes = {c["code"] for c in d["remainingCourses"]}
    assert scene.base["code"] not in codes and scene.failed["code"] in codes
    studying = next(c for c in d["remainingCourses"] if c["code"] == scene.advanced["code"])
    assert studying["status"] == "studying"
    assert d["mapHref"] == "/sinh-vien/chuong-trinh"
    assert out.card is not None and out.card["href"] == "/sinh-vien/chuong-trinh"
    assert {"27", "30", "3"} <= out.facts


async def test_registration_board_numbers(scene: Scene) -> None:
    out = await run_tool("get_registration_board", {"course_code": scene.advanced["code"]}, ctx(scene))
    d = out.data
    assert (d["registeredCredits"], d["maxCredits"], d["remainingCapacity"]) == (3, 9, 6)
    assert d["period"]["status"] == "open"
    assert d["enrolledClassCodes"] == [scene.enrolled_section["code"]]
    course = d["course"]
    assert course["code"] == scene.advanced["code"]
    assert {c["classCode"] for c in course["classes"]} == {
        scene.enrolled_section["code"],
        scene.advanced_section["code"],
    }
    assert scene.enrolled_section["code"] in out.facts and "6" in out.facts
    assert out.card is not None and out.card["href"] == "/sinh-vien/dang-ky-hoc-phan"


async def test_registration_board_unknown_course(scene: Scene) -> None:
    out = await run_tool("get_registration_board", {"course_code": "QQ9999"}, ctx(scene))
    assert out.data["course"] is None


async def test_timetable_current_week(scene: Scene) -> None:
    out = await run_tool("get_timetable", {"week": "current"}, ctx(scene))
    d = out.data
    assert d["inSemester"] is True and d["week"] == 5  # học kỳ World bắt đầu 30 ngày trước
    assert d["sessions"] == [
        {
            "day": "Thứ 2",
            "periods": "1–3",
            "time": "07:00–09:30",
            "courseCode": scene.advanced["code"],
            "courseName": scene.advanced["name"],
            "classCode": scene.enrolled_section["code"],
            "room": "ZZT.101",
        }
    ]
    assert out.card is not None and out.card["href"] == "/sinh-vien/thoi-khoa-bieu"


async def test_timetable_before_semester(scene: Scene) -> None:
    w: World = scene.world
    out = await run_tool("get_timetable", {"week": "current"}, ctx(scene, w.now - 40 * DAY))
    d = out.data
    assert d["inSemester"] is False and "sessions" not in d
    assert re.fullmatch(r"\d{2}/\d{2}/\d{4}", d["semesterStartsOn"])
    assert d["registeredClassCodes"] == [scene.enrolled_section["code"]]


async def test_timetable_next_week_after_last_week(scene: Scene) -> None:
    near_end = scene.world.now + 119 * DAY  # học kỳ kết thúc sau 120 ngày
    out = await run_tool("get_timetable", {"week": "next"}, ctx(scene, near_end))
    d = out.data
    assert d["sessions"] == [] and d["afterSemester"] is True


async def test_grades_scopes(scene: Scene) -> None:
    summary = (await run_tool("get_grades", {"scope": "summary"}, ctx(scene))).data
    assert summary["summary"]["creditsEarned"] == 3 and summary["summary"]["failedPending"] == 1
    assert "courses" not in summary
    latest = (await run_tool("get_grades", {"scope": "latest_term"}, ctx(scene))).data
    assert latest["term"] == "Học kỳ 1 năm học 2025–2026"
    assert {(c["courseCode"], c["total"], c["letter"]) for c in latest["courses"]} == {
        (scene.base["code"], 8.0, "B+"),
        (scene.failed["code"], 3.0, "F"),
    }


async def test_big_transcript_is_truncated(scene: Scene) -> None:
    w = scene.world
    other = await w.student()
    old = await w.db["semesters"].find_one({"code": {"$regex": "^ZZT-OLD"}})
    assert old is not None
    for _ in range(65):
        c = await w.course(3)
        await w.db["grades"].insert_one(
            {
                "studentId": other.student_id,
                "courseId": c["_id"],
                "semesterId": old["_id"],
                "credits": 3,
                "finalScore": 7.5,
                "letter": "B",
            }
        )
    out = await run_tool("get_grades", {"scope": "all"}, ToolContext(w.db, other.actor, w.now))
    assert len(json.dumps(out.data, ensure_ascii=False)) <= 4000
    assert out.data["truncated"] is True
    assert 0 < len(out.data["courses"]) <= 30


async def test_no_student_profile_returns_empty_marker(scene: Scene) -> None:
    ghost = {"id": str(ObjectId()), "name": "x", "username": "x", "role": "student"}
    out = await run_tool("get_grades", {}, ToolContext(scene.world.db, ghost, scene.world.now))  # type: ignore[arg-type]
    assert out.data == {"available": False}
