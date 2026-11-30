"""Kịch bản AI giả cho E2E / quay video: chọn theo câu hỏi, điền chữ từ kết quả công cụ (kể cả đường dẫn lồng)."""

from typing import Any

import pytest

from app.assistant import fake_scripts as fs
from app.assistant.llm import LlmRequest, ScriptedProvider, TextDelta, ToolCall, ToolResult, ToolRound


async def run(question: str, tool_data: dict[str, Any] | None = None) -> tuple[list[ToolCall], str]:
    p = ScriptedProvider(fs.E2E_SCRIPTS, fs.E2E_DEFAULT)
    req = LlmRequest(system="", history=[], question=question, tools=[])
    if tool_data is not None:
        req.rounds = [ToolRound([], [ToolResult("c", "x", tool_data)])]
    events = [e async for e in p.stream(req)]
    return [e for e in events if isinstance(e, ToolCall)], "".join(e.text for e in events if isinstance(e, TextDelta))


@pytest.mark.parametrize(
    ("question", "tool", "data", "expected"),
    [
        (
            fs.CHIP_CREDITS,
            "get_curriculum_progress",
            {"remainingCredits": 37, "earnedCredits": 86, "totalCredits": 123, "remainingCourseCount": 12},
            "Bạn còn thiếu **37 tín chỉ** (đã tích lũy 86/123 tín chỉ, còn 12 học phần).",
        ),
        (
            fs.CHIP_PERIOD,
            "get_registration_board",
            {"period": {"name": "Đợt 1", "closesAt": "23:59 31/12/2026"}, "registeredCredits": 0, "maxCredits": 25},
            "Đợt 1 đang mở tới **23:59 31/12/2026**. Bạn đã đăng ký 0/25 tín chỉ.",
        ),
        (
            fs.CHIP_WHY,
            "explain_registration",
            {"violations": [{"code": "PREREQUISITE_NOT_MET", "message": "Chưa đạt học phần tiên quyết: SE4003."}]},
            "Lớp SE4999-01 chưa đăng ký được vì: Chưa đạt học phần tiên quyết: SE4003.",
        ),
    ],
)
async def test_chip_scripts_call_tool_then_fill_answer(
    question: str, tool: str, data: dict[str, Any], expected: str
) -> None:
    calls, _ = await run(question)
    assert [c.name for c in calls] == [tool]
    _, text = await run(question, data)
    assert expected in text and "{" not in text


async def test_unknown_question_gets_scope_reply() -> None:
    calls, text = await run("thời tiết hôm nay?")
    assert calls == [] and text.startswith("Mình chỉ hỗ trợ việc học vụ")
