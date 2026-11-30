"""Tối thiểu hóa theo GIÁ TRỊ (red team #8): lấy họ tên, MSSV, email, tên đăng nhập của SV + họ tên GIẢNG VIÊN liên quan
từ chính DB đã dựng → không chuỗi nào xuất hiện trong dữ liệu gửi model; không ObjectId (24 ký tự hex)."""

import re

from app.assistant.tools import ToolContext, run_tool
from tests.assistant.conftest import Scene, as_text

HEX24 = re.compile(r"\b[0-9a-f]{24}\b")


async def test_no_identity_or_lecturer_name_reaches_model(scene: Scene) -> None:
    ctx = ToolContext(scene.world.db, scene.actor, scene.world.now)
    calls = [
        ("get_timetable", {"week": "current"}),
        ("get_grades", {"scope": "all"}),
        ("get_grades", {"scope": "latest_term"}),
        ("get_curriculum_progress", {}),
        ("get_registration_board", {}),
        ("get_registration_board", {"course_code": scene.advanced["code"]}),
        ("explain_registration", {"class_code": scene.advanced_section["code"]}),
        ("explain_registration", {"class_code": scene.locked_section["code"]}),
        ("search_news", {"query": "ZZT"}),
        ("get_guide", {"query": "đăng ký"}),
    ]
    for name, args in calls:
        out = await run_tool(name, args, ctx)
        sent = as_text(out.data)
        for secret in scene.secrets:
            assert secret not in sent, (name, secret)
        assert not HEX24.search(sent), (name, HEX24.search(sent))
        # Thẻ hiển thị cho chính SV cũng không cần họ tên GV / id
        shown = as_text(out.card) + as_text(out.sources)
        assert scene.lecturer["fullName"] not in shown and not HEX24.search(shown), name
