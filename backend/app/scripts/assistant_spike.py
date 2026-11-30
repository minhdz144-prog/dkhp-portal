"""SPIKE Gemini Interactions API (T10.01) — giữ lại làm CÔNG CỤ GHI FIXTURE SSE cho pytest.

Chạy (cần `GEMINI_API_KEY` trong `.env.local`, tốn ~5 lượt gọi hạn mức gói miễn phí):
  uv run python -m app.scripts.assistant_spike [--write-fixtures]

Kiểm: (a) vòng 2 gửi lại `thought` (kèm `signature`) + `function_call` + `function_result` → 200;
(b) lượt hỏi TIẾP chỉ gửi chữ hỏi/đáp của lượt trước → 200; (c) `arguments_delta` nối lại parse được;
(d) thời gian tới chữ đầu `minimal` vs `low`; (e) tiếng Việt NFC đúng dấu.
Chỉ dùng 2 công cụ GIẢ (`get_time`, `get_credit_total` trả số cố định) — KHÔNG dữ liệu sinh viên.
Fixture ghi SSE thô của Google (không có header/khóa) vào `backend/tests/assistant/fixtures/`.
"""

import asyncio
import json
import sys
import time
import unicodedata
from pathlib import Path
from typing import Any

import httpx

from app.core.config import settings

URL = "https://generativelanguage.googleapis.com/v1beta/interactions"
FIXTURES = Path(__file__).resolve().parents[2] / "tests" / "assistant" / "fixtures"

SYSTEM = "Bạn là trợ lý thử nghiệm. Luôn trả lời ngắn gọn bằng tiếng Việt có dấu. Số liệu chỉ lấy từ công cụ."
TOOLS: list[dict[str, Any]] = [
    {
        "type": "function",
        "name": "get_time",
        "description": "Return the current date and time in Vietnam.",
        "parameters": {"type": "object", "properties": {}, "required": []},
    },
    {
        "type": "function",
        "name": "get_credit_total",
        "description": "Return the credits the student earned in one academic term.",
        "parameters": {
            "type": "object",
            "properties": {"term": {"type": "string", "description": "Term label, e.g. 'HK1 2025-2026'"}},
            "required": ["term"],
        },
    },
]
TOOL_RESULTS = {"get_time": {"now": "21/11/2026 11:30"}, "get_credit_total": {"credits": 18}}


def _user(text: str) -> dict[str, Any]:
    return {"type": "user_input", "content": [{"type": "text", "text": text}]}


async def run_round(
    client: httpx.AsyncClient, input_: list[dict[str, Any]], thinking: str = "low"
) -> tuple[int, list[dict[str, Any]], str, float | None, dict[str, Any]]:
    """1 request có stream → (mã HTTP, các step đã dựng lại, SSE thô, giây tới chữ đầu, usage)."""
    body = {
        "model": settings.gemini_model,
        "store": False,
        "stream": True,
        "system_instruction": SYSTEM,
        "input": input_,
        "tools": TOOLS,
        "generation_config": {"thinking_level": thinking, "tool_choice": "auto", "max_output_tokens": 800},
    }
    headers = {"x-goog-api-key": settings.gemini_api_key.get_secret_value(), "accept": "text/event-stream"}
    steps: dict[int, dict[str, Any]] = {}
    args_buf: dict[int, str] = {}
    raw: list[str] = []
    first_text: float | None = None
    usage: dict[str, Any] = {}
    t0 = time.perf_counter()
    async with client.stream("POST", URL, json=body, headers=headers) as r:
        if r.status_code != 200:
            text = (await r.aread()).decode("utf-8", "replace")
            return r.status_code, [], text, None, {}
        async for line in r.aiter_lines():
            raw.append(line)
            if not line.startswith("data:"):
                continue
            payload = line[5:].strip()
            if payload == "[DONE]":
                break
            ev = json.loads(payload)
            et = ev.get("event_type")
            if et == "step.start":
                steps[ev["index"]] = dict(ev["step"])
            elif et == "step.delta":
                d = ev["delta"]
                st = steps.setdefault(ev["index"], {})
                if d.get("type") == "thought_signature":
                    st["signature"] = d["signature"]
                elif d.get("type") == "text":
                    if first_text is None:
                        first_text = time.perf_counter() - t0
                    st["text"] = st.get("text", "") + d.get("text", "")
                elif d.get("type") == "arguments_delta":
                    args_buf[ev["index"]] = args_buf.get(ev["index"], "") + d.get("arguments", "")
                else:
                    print("  ? delta lạ:", json.dumps(d, ensure_ascii=False)[:200])
            elif et == "interaction.completed":
                usage = ev["interaction"].get("usage", {})
            elif et == "error":
                print("  ! error:", payload[:300])
    for i, buf in args_buf.items():
        if not buf:
            continue
        steps[i]["arguments"] = json.loads(buf)
    return 200, [steps[i] for i in sorted(steps)], "\n".join(raw) + "\n", first_text, usage


def _save(name: str, raw: str, write: bool) -> None:
    if write:
        FIXTURES.mkdir(parents=True, exist_ok=True)
        (FIXTURES / name).write_text(raw, encoding="utf-8", newline="\n")
        print(f"  → đã ghi fixtures/{name}")


async def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")  # type: ignore[union-attr]
    write = "--write-fixtures" in sys.argv
    if not settings.gemini_api_key.get_secret_value():
        raise SystemExit("Thiếu GEMINI_API_KEY trong .env.local")
    async with httpx.AsyncClient(timeout=httpx.Timeout(30, connect=10)) as client:
        q1 = "Hôm nay là ngày mấy, và học kỳ HK1 2025-2026 tôi tích lũy được bao nhiêu tín chỉ?"
        print("Vòng 1:", q1)
        code, steps, raw, _, usage = await run_round(client, [_user(q1)])
        print("  HTTP", code, "· step:", [s.get("type") for s in steps], "· usage:", usage.get("total_tokens"))
        _save("spike-round1-tools.sse", raw, write)
        calls = [s for s in steps if s.get("type") == "function_call"]
        for c in calls:
            print("  gọi:", c["name"], c.get("arguments"))
        # (a) vòng 2: gửi lại NGUYÊN các step model trả + function_result theo call_id
        history: list[dict[str, Any]] = [_user(q1), *steps]
        for c in calls:
            history.append(
                {
                    "type": "function_result",
                    "name": c["name"],
                    "call_id": c["id"],
                    "result": [{"type": "text", "text": json.dumps(TOOL_RESULTS[c["name"]], ensure_ascii=False)}],
                }
            )
        code2, steps2, raw2, ft2, usage2 = await run_round(client, history)
        answer = "".join(s.get("text", "") for s in steps2 if s.get("type") == "model_output")
        print("  (a) Vòng 2 HTTP", code2, "· step:", [s.get("type") for s in steps2], f"· chữ đầu {ft2}")
        print("      Trả lời:", answer)
        print("  (e) NFC:", unicodedata.is_normalized("NFC", answer), "· usage:", usage2.get("total_tokens"))
        if code2 != 200:
            print(raw2[:800])
        _save("spike-round2-answer.sse", raw2, write)
        # (b) lượt hỏi tiếp: CHỈ chữ hỏi/đáp lượt trước (không thought, không công cụ)
        q2 = "Cảm ơn. Vậy nếu thêm 3 tín chỉ thì là bao nhiêu?"
        follow = [_user(q1), {"type": "model_output", "content": [{"type": "text", "text": answer}]}, _user(q2)]
        code3, steps3, raw3, ft3, _ = await run_round(client, follow)
        ans3 = "".join(s.get("text", "") for s in steps3 if s.get("type") == "model_output")
        print("  (b) Lượt tiếp HTTP", code3, "· step:", [s.get("type") for s in steps3], f"· chữ đầu {ft3}")
        print("      Trả lời:", ans3 if code3 == 200 else raw3[:600])
        _save("spike-followup.sse", raw3, write)
        # (d) thời gian tới chữ đầu: minimal vs low (câu không cần công cụ)
        for level in ("minimal", "low"):
            code4, _, raw4, ft4, u4 = await run_round(client, [_user("Chào bạn, giới thiệu ngắn 1 câu.")], level)
            print(f"  (d) {level}: HTTP {code4} · chữ đầu {ft4} · thought {u4.get('total_thought_tokens')}")
            if level == "low":
                _save("spike-text-only.sse", raw4, write)


if __name__ == "__main__":
    asyncio.run(main())
