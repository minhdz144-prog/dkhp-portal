"""Adapter Gemini (Interactions API) — chạy trên SSE THẬT ghi từ spike (`fixtures/spike-*.sse`) + SSE tự dựng (ca biên).

Không ra mạng: `httpx.MockTransport` thay Google; tấm chắn ở `tests/conftest.py` chặn mọi request khác.
"""

import json
import logging
import unicodedata
from collections.abc import AsyncIterator, Callable
from typing import Any

import anyio
import httpx
import pytest
from pydantic import SecretStr

from app.assistant.gemini import GeminiProvider
from app.assistant.llm import (
    ChatMessage,
    Finish,
    LlmError,
    LlmEvent,
    LlmRequest,
    TextDelta,
    ToolCall,
    ToolResult,
    ToolRound,
)
from app.core.config import Settings
from tests.assistant.conftest import fixture_bytes

KEY = "AIzaKHOA-GIA-CHI-DE-TEST"
QUESTION = "Câu hỏi bí mật của sinh viên 0901234567"


def make_settings(**kw: Any) -> Settings:
    base: dict[str, Any] = {
        "mongodb_uri": "mongodb://localhost/x",
        "_env_file": None,
        "ai_provider": "gemini",
        "gemini_api_key": SecretStr(KEY),
    }
    return Settings(**{**base, **kw})


def req(**kw: Any) -> LlmRequest:
    base: dict[str, Any] = {"system": "Hệ thống", "history": [], "question": QUESTION, "tools": []}
    return LlmRequest(**{**base, **kw})


def sse(*events: dict[str, Any] | str) -> bytes:
    """Dựng SSE kiểu Google: `event:` + `data:` + dòng trống; chuỗi = dòng thô."""
    out: list[str] = []
    for ev in events:
        if isinstance(ev, str):
            out.append(ev)
            continue
        out.append(f"event: {ev['event_type']}\ndata: {json.dumps(ev, ensure_ascii=False)}\n")
    out.append("event: done\ndata: [DONE]\n")
    return "\n".join(out).encode()


COMPLETED = {
    "event_type": "interaction.completed",
    "interaction": {"status": "completed", "usage": {"total_tokens": 9}},
}


class Recorder:
    """Transport giả: trả lần lượt các phản hồi, ghi lại request."""

    def __init__(self, *responses: httpx.Response | Callable[[httpx.Request], httpx.Response]) -> None:
        self.responses = list(responses)
        self.requests: list[httpx.Request] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        r = self.responses.pop(0)
        return r(request) if callable(r) else r

    def bodies(self) -> list[dict[str, Any]]:
        return [json.loads(r.content) for r in self.requests]


def ok_stream(body: bytes) -> httpx.Response:
    return httpx.Response(200, headers={"content-type": "text/event-stream"}, content=body)


async def collect(provider: GeminiProvider, request: LlmRequest, charge: Any = None) -> list[LlmEvent]:
    return [e async for e in provider.stream(request, charge=charge)]


def provider(rec: Recorder, **kw: Any) -> GeminiProvider:
    return GeminiProvider(make_settings(**kw.pop("settings", {})), transport=httpx.MockTransport(rec), **kw)


async def test_text_stream_from_real_fixture() -> None:
    rec = Recorder(ok_stream(fixture_bytes("spike-round2-answer.sse")))
    events = await collect(provider(rec), req())
    deltas = [e.text for e in events if isinstance(e, TextDelta)]
    assert deltas == ["Hôm", " nay là ngày 21/11/2026. Trong học kỳ", " HK1 2025-2026, bạn tích lũy được 18 tín chỉ."]
    assert unicodedata.is_normalized("NFC", "".join(deltas))
    fin = events[-1]
    assert isinstance(fin, Finish)
    assert fin.reason == "completed" and fin.usage["total_tokens"] == 296 and fin.model == "gemini-3.5-flash-lite"


async def test_tool_calls_from_real_fixture_keep_signature_for_next_round() -> None:
    rec = Recorder(ok_stream(fixture_bytes("spike-round1-tools.sse")))
    events = await collect(provider(rec), req())
    calls = [e for e in events if isinstance(e, ToolCall)]
    assert [(c.name, c.args) for c in calls] == [("get_time", {}), ("get_credit_total", {"term": "HK1 2025-2026"})]
    assert calls[0].id == "call_8889277214691666954"
    fin = events[-1]
    assert isinstance(fin, Finish) and fin.reason == "requires_action"
    # Step dựng lại để gửi vòng sau: thought GIỮ chữ ký, function_call có tham số đã parse
    assert fin.steps[0]["type"] == "thought" and fin.steps[0]["signature"].startswith("Eo4B")
    assert fin.steps[2] == {
        "type": "function_call",
        "id": "call_8889277214691664075",
        "name": "get_credit_total",
        "arguments": {"term": "HK1 2025-2026"},
    }


async def test_arguments_delta_split_mid_json() -> None:
    start = {
        "event_type": "step.start",
        "index": 0,
        "step": {"type": "function_call", "id": "c1", "name": "explain_registration", "arguments": {}},
    }
    parts = ['{"class_', 'code":"SE49', '99-01"}']
    deltas = [
        {"event_type": "step.delta", "index": 0, "delta": {"type": "arguments_delta", "arguments": p}} for p in parts
    ]
    body = sse(start, *deltas, {"event_type": "step.stop", "index": 0}, COMPLETED)
    events = await collect(provider(Recorder(ok_stream(body))), req())
    calls = [e for e in events if isinstance(e, ToolCall)]
    assert calls == [ToolCall(id="c1", name="explain_registration", args={"class_code": "SE4999-01"})]


async def test_unknown_events_and_deltas_are_skipped() -> None:
    body = sse(
        {"event_type": "something.new", "foo": 1},
        {"event_type": "step.start", "index": 0, "step": {"type": "model_output"}},
        {"event_type": "step.delta", "index": 0, "delta": {"type": "thought_summary", "text": "nghĩ"}},
        {"event_type": "step.delta", "index": 0, "delta": {"type": "kieu_moi", "x": 2}},
        {"event_type": "step.delta", "index": 0, "delta": {"type": "text", "text": "Chào"}},
        ": comment SSE",
        {"event_type": "step.stop", "index": 0},
        COMPLETED,
    )
    events = await collect(provider(Recorder(ok_stream(body))), req())
    assert [e.text for e in events if isinstance(e, TextDelta)] == ["Chào"]
    assert isinstance(events[-1], Finish)


def error_response(status: int, payload: Any) -> httpx.Response:
    return httpx.Response(status, json=payload)


@pytest.mark.parametrize(
    ("status", "payload", "kind"),
    [
        (429, {"error": {"code": "rate_limit_exceeded", "message": "Too many requests per minute"}}, "rate_limited"),
        (
            429,
            {
                "error": {
                    "code": 429,
                    "status": "RESOURCE_EXHAUSTED",
                    "details": [{"violations": [{"quotaId": "GenerateRequestsPerDayPerProjectPerModel-FreeTier"}]}],
                }
            },
            "quota_exhausted",
        ),
        (429, {"error": {"code": "quota_exceeded", "message": "daily"}}, "quota_exhausted"),
        (400, {"error": {"code": "safety", "message": "Input blocked: safety"}}, "safety"),
        (
            400,
            [{"error": {"code": 400, "status": "INVALID_ARGUMENT", "details": [{"reason": "API_KEY_INVALID"}]}}],
            "auth",
        ),
        (403, {"error": {"code": "permission_denied", "message": "denied"}}, "auth"),
        (400, {"error": {"code": "invalid_request", "message": "Unknown parameter"}}, "bad_request"),
        (404, {"error": {"code": "not_found", "message": "Model not found"}}, "bad_request"),
    ],
)
async def test_http_errors_map_to_kind(status: int, payload: Any, kind: str) -> None:
    rec = Recorder(error_response(status, payload), error_response(status, payload))
    with pytest.raises(LlmError) as e:
        await collect(provider(rec, settings={"gemini_fallback_model": ""}), req(allow_fallback=False))
    assert e.value.kind == kind
    assert len(rec.requests) == 1  # lỗi không thử lại khi tắt dự phòng


async def test_daily_quota_is_never_retried_even_with_fallback() -> None:
    payload = {"error": {"code": "quota_exceeded", "message": "per day"}}
    rec = Recorder(error_response(429, payload), error_response(429, payload))
    with pytest.raises(LlmError) as e:
        await collect(provider(rec), req())
    assert e.value.kind == "quota_exhausted"
    assert len(rec.requests) == 1


async def test_503_before_first_byte_retries_once_on_fallback_model_and_charges_each_request() -> None:
    charges: list[int] = []

    async def charge() -> None:
        charges.append(1)

    rec = Recorder(error_response(503, {"error": {"code": "service_unavailable"}}), ok_stream(sse(COMPLETED)))
    events = await collect(provider(rec), req(), charge)
    assert [b["model"] for b in rec.bodies()] == ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]
    assert len(charges) == 2  # trừ lượt gọi toàn hệ thống cho TỪNG request, kể cả lần thử lại
    fin = events[-1]
    assert isinstance(fin, Finish) and fin.model == "gemini-3.1-flash-lite"


async def test_429_minute_retries_on_fallback_then_gives_up() -> None:
    p = {"error": {"code": "rate_limit_exceeded"}}
    rec = Recorder(error_response(429, p), error_response(429, p), error_response(429, p))
    with pytest.raises(LlmError) as e:
        await collect(provider(rec), req())
    assert e.value.kind == "rate_limited"
    assert len(rec.requests) == 2  # 1 lần thử lại duy nhất


async def test_eval_mode_disables_fallback() -> None:
    rec = Recorder(error_response(503, {"error": {"code": "service_unavailable"}}))
    with pytest.raises(LlmError) as e:
        await collect(provider(rec), req(allow_fallback=False))
    assert e.value.kind == "unavailable"
    assert len(rec.requests) == 1


async def test_error_after_first_byte_is_not_retried() -> None:
    body = sse(
        {"event_type": "step.start", "index": 0, "step": {"type": "model_output"}},
        {"event_type": "step.delta", "index": 0, "delta": {"type": "text", "text": "Đang"}},
        {"event_type": "error", "error": {"code": "service_unavailable", "message": "overloaded"}},
    )
    rec = Recorder(ok_stream(body), ok_stream(sse(COMPLETED)))
    got: list[LlmEvent] = []
    with pytest.raises(LlmError) as e:
        async for ev in provider(rec).stream(req()):
            got.append(ev)
    assert e.value.kind == "unavailable"
    assert [x.text for x in got if isinstance(x, TextDelta)] == ["Đang"]
    assert len(rec.requests) == 1


async def test_in_stream_safety_error() -> None:
    body = sse({"event_type": "error", "error": {"code": "jailbreak", "message": "Input blocked: jailbreak"}})
    with pytest.raises(LlmError) as e:
        await collect(provider(Recorder(ok_stream(body))), req())
    assert e.value.kind == "safety"


async def test_stream_cut_without_completed_is_unavailable() -> None:
    body = b'event: step.start\ndata: {"event_type":"step.start","index":0,"step":{"type":"model_output"}}\n\n'
    with pytest.raises(LlmError) as e:
        await collect(provider(Recorder(ok_stream(body)), settings={"gemini_fallback_model": ""}), req())
    assert e.value.kind == "unavailable"


async def test_bad_arguments_json_is_malformed() -> None:
    body = sse(
        {"event_type": "step.start", "index": 0, "step": {"type": "function_call", "id": "c", "name": "x"}},
        {"event_type": "step.delta", "index": 0, "delta": {"type": "arguments_delta", "arguments": "{khong-phai-json"}},
        {"event_type": "step.stop", "index": 0},
        COMPLETED,
    )
    with pytest.raises(LlmError) as e:
        await collect(provider(Recorder(ok_stream(body))), req())
    assert e.value.kind == "malformed"


class SlowStream(httpx.AsyncByteStream):
    def __init__(self, first: bytes, pause: float) -> None:
        self.first, self.pause = first, pause

    async def __aiter__(self) -> AsyncIterator[bytes]:
        yield self.first
        await anyio.sleep(self.pause)
        yield b"data: [DONE]\n\n"


async def test_silence_longer_than_idle_timeout_is_timeout() -> None:
    first = b'event: x\ndata: {"event_type":"interaction.created","interaction":{}}\n\n'
    rec = Recorder(httpx.Response(200, stream=SlowStream(first, 5)))
    with pytest.raises(LlmError) as e:
        await collect(provider(rec, idle_timeout_s=0.2), req())
    assert e.value.kind == "timeout"


async def test_request_mapping_to_interactions_body() -> None:
    rec = Recorder(ok_stream(sse(COMPLETED)))
    tools = [{"name": "get_grades", "description": "d", "parameters": {"type": "object", "properties": {}}}]
    prior_steps = [
        {"type": "thought", "signature": "SIG"},
        {"type": "function_call", "id": "c9", "name": "get_grades", "arguments": {}},
    ]
    r = req(
        history=[ChatMessage("user", "Hỏi cũ"), ChatMessage("model", "Đáp cũ")],
        tools=tools,
        rounds=[
            ToolRound(steps=prior_steps, results=[ToolResult(call_id="c9", name="get_grades", data={"gpa4": 3.2})])
        ],
        tool_choice="none",
        max_output_tokens=500,
    )
    await collect(provider(rec), r)
    body = rec.bodies()[0]
    request = rec.requests[0]
    assert request.headers["x-goog-api-key"] == KEY
    assert str(request.url) == "https://generativelanguage.googleapis.com/v1beta/interactions"
    assert body["store"] is False and body["stream"] is True
    assert body["system_instruction"] == "Hệ thống"
    assert body["generation_config"] == {"thinking_level": "low", "tool_choice": "none", "max_output_tokens": 500}
    assert not {"temperature", "top_p", "top_k"} & set(json.dumps(body).split('"'))
    assert body["tools"] == [{"type": "function", **tools[0]}]
    assert body["input"] == [
        {"type": "user_input", "content": [{"type": "text", "text": "Hỏi cũ"}]},
        {"type": "model_output", "content": [{"type": "text", "text": "Đáp cũ"}]},
        {"type": "user_input", "content": [{"type": "text", "text": QUESTION}]},
        *prior_steps,
        {
            "type": "function_result",
            "name": "get_grades",
            "call_id": "c9",
            "result": [{"type": "text", "text": '{"gpa4":3.2}'}],
        },
    ]


async def test_charge_refusal_stops_before_any_http_request() -> None:
    class Denied(Exception):
        pass

    async def charge() -> None:
        raise Denied

    rec = Recorder(ok_stream(sse(COMPLETED)))
    with pytest.raises(Denied):
        await collect(provider(rec), req(), charge)
    assert rec.requests == []


async def test_logs_never_contain_key_or_question(caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.DEBUG)
    rec = Recorder(
        error_response(503, {"error": {"code": "service_unavailable", "message": QUESTION}}),
        error_response(503, {"error": {"code": "service_unavailable", "message": QUESTION}}),
    )
    with pytest.raises(LlmError) as e:
        await collect(provider(rec), req())
    await collect(provider(Recorder(ok_stream(fixture_bytes("spike-round2-answer.sse")))), req())
    text = "\n".join(r.getMessage() + str(r.args) for r in caplog.records) + repr(e.value) + str(e.value)
    assert KEY not in text and QUESTION not in text and "0901234567" not in text
    assert any("gemini" in r.getMessage().lower() for r in caplog.records)  # có log cấu trúc (mã, model, độ trễ)
