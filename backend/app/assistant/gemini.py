"""Adapter DUY NHẤT với Google: Gemini **Interactions API** (`POST /v1beta/interactions`), stream, `store: false`.

Spike 21/11/2026 (`plans/261118-1328-tro-ly-ai/research/spike-01-ket-qua.md`): không trạng thái + chữ chảy dần + 2 vòng
công cụ đều 200 → giữ Interactions (phương án B `generateContent` không cần). Định dạng SSE đo được:
  step.start{index, step:{type: thought|function_call|model_output, id?, name?, arguments?}}
  step.delta{index, delta:{type: text|thought_signature|arguments_delta, text|signature|arguments}}
  step.stop · interaction.completed{interaction:{status, usage}} · error{error:{code, message}} · `data: [DONE]`
Vòng sau trong CÙNG câu hỏi phải gửi lại NGUYÊN step `thought` (kèm chữ ký) + `function_call` rồi `function_result`.

Thử lại CHỈ khi chưa phát sự kiện nào cho bộ điều phối: 429-phút / 5xx → 1 lần sang model dự phòng; 429-ngày → không.
Log chỉ: loại lỗi, mã HTTP, model, độ trễ, token — KHÔNG thân request/phản hồi (có câu hỏi), KHÔNG khóa.
"""

import json
import logging
import time
from collections.abc import AsyncGenerator, AsyncIterator
from typing import Any

import anyio
import httpx

from app.assistant.llm import (
    Charge,
    Finish,
    LlmError,
    LlmErrorKind,
    LlmEvent,
    LlmRequest,
    TextDelta,
    ToolCall,
)
from app.core.config import Settings

URL = "https://generativelanguage.googleapis.com/v1beta/interactions"
logger = logging.getLogger("lo_trinh.assistant")

_RATE_CODES = {"rate_limit_exceeded", "too_many_requests", "resource_exhausted", "quota_exceeded", "429"}
_DAILY_MARKS = ("quota_exceeded", "perday", "per_day", "per day")
_SAFETY_CODES = {"safety", "jailbreak", "prohibited_content", "blocklist", "spii", "recitation"}
_AUTH_CODES = {"permission_denied", "unauthenticated", "401", "403"}
_UNAVAILABLE_CODES = {"api_error", "service_unavailable", "internal", "unavailable", "overloaded", "500", "502", "503"}

_shared: httpx.AsyncClient | None = None


def _new_client(transport: httpx.AsyncBaseTransport | None = None) -> httpx.AsyncClient:
    # Kết nối 10 s; đọc: tự canh "im lặng giữa 2 sự kiện" bằng anyio (idle_timeout_s) để test được với MockTransport
    return httpx.AsyncClient(transport=transport, timeout=httpx.Timeout(60, connect=10), follow_redirects=False)


def shared_client() -> httpx.AsyncClient:
    """1 client cho mỗi tiến trình (giữ kết nối TLS tới Google) — đóng ở lifespan như client MongoDB."""
    global _shared
    if _shared is None:
        _shared = _new_client()
    return _shared


async def close_shared_client() -> None:
    global _shared
    if _shared is not None:
        await _shared.aclose()
        _shared = None


def _error_dict(payload: Any) -> dict[str, Any]:
    if isinstance(payload, list) and payload:
        payload = payload[0]
    if isinstance(payload, dict):
        err = payload.get("error", payload)
        if isinstance(err, dict):
            return err
    return {}


def classify(status: int | None, payload: Any) -> LlmErrorKind:
    """Mã HTTP + thân lỗi của Google (2 dạng: `{error:{code:int,status,details}}` và `{error:{code:str,message}}`)."""
    err = _error_dict(payload)
    code = str(err.get("code", "")).lower()
    gstatus = str(err.get("status", "")).lower()
    message = str(err.get("message", "")).lower()
    blob = json.dumps(payload, ensure_ascii=False).lower() if payload is not None else ""
    if status == 429 or code in _RATE_CODES or gstatus == "resource_exhausted":
        return "quota_exhausted" if any(m in blob for m in _DAILY_MARKS) else "rate_limited"
    if code in _SAFETY_CODES or message.startswith("input blocked"):
        return "safety"
    if status in (401, 403) or code in _AUTH_CODES or gstatus == "permission_denied" or "api_key_invalid" in blob:
        return "auth"
    if status in (408, 504) or code == "deadline_exceeded":
        return "timeout"
    if (status is not None and status >= 500) or code in _UNAVAILABLE_CODES:
        return "unavailable"
    return "bad_request"


def _text(text: str) -> list[dict[str, str]]:
    return [{"type": "text", "text": text}]


def build_body(req: LlmRequest, model: str, s: Settings) -> dict[str, Any]:
    """`LlmRequest` → thân request Interactions. KHÔNG gửi temperature/top_p/top_k (dòng 3.x bỏ qua, sắp trả 400)."""
    items: list[dict[str, Any]] = []
    for m in req.history:
        items.append({"type": "user_input" if m.role == "user" else "model_output", "content": _text(m.text)})
    items.append({"type": "user_input", "content": _text(req.question)})
    for rnd in req.rounds:
        items.extend(rnd.steps)
        for r in rnd.results:
            data = json.dumps(r.data, ensure_ascii=False, separators=(",", ":"))
            items.append({"type": "function_result", "name": r.name, "call_id": r.call_id, "result": _text(data)})
    body: dict[str, Any] = {
        "model": model,
        "store": False,  # Google không lưu (gói miễn phí mặc định lưu 1 ngày)
        "stream": True,
        "system_instruction": req.system,
        "input": items,
        "generation_config": {
            "thinking_level": s.gemini_thinking_level,
            "tool_choice": req.tool_choice,
            "max_output_tokens": req.max_output_tokens,
        },
    }
    if req.tools:
        body["tools"] = [{"type": "function", **t} for t in req.tools]
    return body


class _SseState:
    """Dựng lại step từ các sự kiện SSE (thứ tự theo `index`)."""

    def __init__(self) -> None:
        self.steps: dict[int, dict[str, Any]] = {}
        self.args: dict[int, str] = {}
        self.text: dict[int, str] = {}
        self.completed = False
        self.done = False
        self.status = ""
        self.usage: dict[str, Any] = {}

    def feed(self, line: str) -> list[LlmEvent]:
        if not line.startswith("data:"):
            return []  # `event:` (thông tin trùng event_type), dòng trống, chú thích SSE
        payload = line[5:].strip()
        if payload == "[DONE]":
            self.done = True
            return []
        try:
            ev = json.loads(payload)
        except ValueError:
            raise LlmError("malformed") from None
        if not isinstance(ev, dict):
            return []
        kind = ev.get("event_type")
        idx = ev.get("index")
        if kind == "step.start" and isinstance(idx, int):
            self.steps[idx] = dict(ev.get("step") or {})
        elif kind == "step.delta" and isinstance(idx, int):
            return self._delta(idx, ev.get("delta") or {})
        elif kind == "step.stop" and isinstance(idx, int):
            return self._stop(idx)
        elif kind == "interaction.completed":
            inter = ev.get("interaction") or {}
            self.completed = True
            self.status = str(inter.get("status", ""))
            self.usage = dict(inter.get("usage") or {})
        elif kind == "error":
            raise LlmError(classify(None, {"error": ev.get("error") or {}}))
        return []  # sự kiện lạ: bỏ qua (khuyến nghị của Google)

    def _delta(self, idx: int, d: dict[str, Any]) -> list[LlmEvent]:
        step = self.steps.setdefault(idx, {})
        kind = d.get("type")
        if kind == "text" and step.get("type", "model_output") == "model_output":
            text = str(d.get("text", ""))
            self.text[idx] = self.text.get(idx, "") + text
            return [TextDelta(text)] if text else []
        if kind == "thought_signature":
            step["signature"] = d.get("signature", "")
        elif kind == "arguments_delta":
            self.args[idx] = self.args.get(idx, "") + str(d.get("arguments", ""))
        return []

    def _stop(self, idx: int) -> list[LlmEvent]:
        step = self.steps.get(idx, {})
        if step.get("type") != "function_call":
            return []
        buf = self.args.get(idx, "")
        try:
            args = json.loads(buf) if buf else dict(step.get("arguments") or {})
        except ValueError:
            raise LlmError("malformed") from None
        if not isinstance(args, dict):
            raise LlmError("malformed")
        step["arguments"] = args
        return [ToolCall(str(step.get("id", "")), str(step.get("name", "")), args)]

    def rebuilt_steps(self) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        for idx in sorted(self.steps):
            st = self.steps[idx]
            kind = st.get("type")
            if kind == "thought":
                out.append({"type": "thought", **({"signature": st["signature"]} if st.get("signature") else {})})
            elif kind == "function_call":
                out.append(
                    {"type": "function_call", "id": st.get("id"), "name": st.get("name"), "arguments": st["arguments"]}
                )
            elif kind == "model_output" and self.text.get(idx):
                out.append({"type": "model_output", "content": _text(self.text[idx])})
        return out


class GeminiProvider:
    name = "gemini"

    def __init__(
        self, s: Settings, transport: httpx.AsyncBaseTransport | None = None, idle_timeout_s: float = 30
    ) -> None:
        self.settings = s
        self.model = s.gemini_model
        self.idle_timeout_s = idle_timeout_s
        self._client = _new_client(transport) if transport is not None else None

    def _http(self) -> httpx.AsyncClient:
        return self._client if self._client is not None else shared_client()

    def _models(self, req: LlmRequest) -> list[str]:
        fb = self.settings.gemini_fallback_model
        return [self.model, fb] if req.allow_fallback and fb and fb != self.model else [self.model]

    async def stream(self, req: LlmRequest, charge: Charge | None = None) -> AsyncIterator[LlmEvent]:
        models = self._models(req)
        for attempt, model in enumerate(models):
            if charge is not None:
                await charge()
            emitted = False
            t0 = time.perf_counter()
            gen = self._once(req, model)
            try:
                async for ev in gen:
                    emitted = True
                    if isinstance(ev, Finish):
                        logger.info(
                            "gemini xong model=%s ms=%d status=%s tokens=%s",
                            model,
                            (time.perf_counter() - t0) * 1000,
                            ev.reason,
                            ev.usage.get("total_tokens"),
                        )
                    yield ev
                return
            except LlmError as e:
                logger.warning(
                    "gemini lỗi kind=%s http=%s model=%s ms=%d",
                    e.kind,
                    e.status,
                    model,
                    (time.perf_counter() - t0) * 1000,
                )
                retry = not emitted and e.kind in ("rate_limited", "unavailable") and attempt + 1 < len(models)
                if not retry:
                    raise
            finally:
                await gen.aclose()  # bị đóng giữa chừng (Dừng) → đóng ngay kết nối tới Google, không chờ bộ gom rác

    async def _once(self, req: LlmRequest, model: str) -> AsyncGenerator[LlmEvent]:
        headers = {
            "x-goog-api-key": self.settings.gemini_api_key.get_secret_value(),
            "accept": "text/event-stream",
        }
        state = _SseState()
        try:
            async with self._http().stream(
                "POST", URL, json=build_body(req, model, self.settings), headers=headers
            ) as r:
                if r.status_code != 200:
                    raw = await r.aread()
                    try:
                        payload: Any = json.loads(raw)
                    except ValueError:
                        payload = None
                    raise LlmError(classify(r.status_code, payload), r.status_code)
                lines = r.aiter_lines()
                while not state.done:
                    try:
                        with anyio.fail_after(self.idle_timeout_s):
                            line = await anext(lines)
                    except StopAsyncIteration:
                        break
                    except TimeoutError:
                        raise LlmError("timeout") from None
                    for ev in state.feed(line):
                        yield ev
        except httpx.TimeoutException:
            raise LlmError("timeout") from None
        except httpx.TransportError:
            raise LlmError("unavailable") from None
        if not state.completed:
            raise LlmError("unavailable")  # luồng bị cắt giữa chừng
        yield Finish(state.status, state.usage, state.rebuilt_steps(), model)
