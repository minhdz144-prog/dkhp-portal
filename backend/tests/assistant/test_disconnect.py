"""NGẮT KẾT NỐI THẬT (Dừng / đóng tab) — red team #1: gọi app ASGI trực tiếp với `asgi.spec_version = 2.3` như uvicorn
→ Starlette nghe `http.disconnect` trong task group và HỦY cả nhóm; mọi `await` trong dọn dẹp bị hủy LẶP LẠI nếu không
che chắn. `task.cancel()` không tái hiện được (chỉ hủy 1 lần) → không dùng.

Kỳ vọng: tin trợ lý lưu `stopped` với phần đã chảy, khóa đã nhả (câu kế tiếp hỏi được NGAY, không `AI_BUSY`).
"""

import json
import uuid
from typing import Any

import anyio
from httpx import AsyncClient
from pymongo.asynchronous.database import AsyncDatabase

from app.assistant.llm import Say, ScriptedProvider
from app.core.config import settings
from app.core.db import Doc
from app.main import app
from tests.assistant.conftest import StudentApi, make_student, parse_ndjson

SLOW = "trả lời chậm"


def scope(sv: StudentApi) -> dict[str, Any]:
    return {
        "type": "http",
        "asgi": {"version": "3.0", "spec_version": "2.3"},
        "http_version": "1.1",
        "method": "POST",
        "scheme": "http",
        "path": "/me/assistant/messages",
        "raw_path": b"/me/assistant/messages",
        "query_string": b"",
        "root_path": "",
        "headers": [
            (b"host", b"test"),
            (b"content-type", b"application/json"),
            (b"x-internal-key", settings.internal_api_key.encode()),
            (b"cookie", f"lt_session={sv.api.token}".encode()),
        ],
        "client": ("127.0.0.1", 50000),
        "server": ("test", 80),
    }


async def run_until_disconnect(sv: StudentApi, *, block_send_after_delta: bool) -> list[dict[str, Any]]:
    payload = json.dumps({"text": SLOW, "clientId": str(uuid.uuid4())}).encode()
    first_delta = anyio.Event()
    sent: list[dict[str, Any]] = []
    asked = False

    async def receive() -> dict[str, Any]:
        nonlocal asked
        if not asked:
            asked = True
            return {"type": "http.request", "body": payload, "more_body": False}
        await first_delta.wait()
        return {"type": "http.disconnect"}

    async def send(message: dict[str, Any]) -> None:
        sent.append(message)
        if message["type"] == "http.response.body" and b'"t":"delta"' in message.get("body", b""):
            first_delta.set()
            if block_send_after_delta:
                await anyio.sleep_forever()  # trình duyệt chậm: luồng đang đứng ở `yield` lúc bị ngắt

    with anyio.fail_after(10):
        await app(scope(sv), receive, send)  # type: ignore[arg-type]
    return sent


async def assert_stopped_and_free(adb: AsyncDatabase[Doc], sv: StudentApi) -> None:
    conv = await adb["assistant_conversations"].find_one({"userId": sv.uid})
    assert conv is not None
    msg = conv["messages"][-1]
    assert msg["role"] == "assistant" and msg["status"] == "stopped", msg
    assert msg["text"].startswith("Phần đầu.") and "phần ba" not in msg["text"]
    assert "0901234567" not in msg["text"]  # phần dở cũng được LỌC trước khi lưu
    assert await adb["assistant_usage"].count_documents({"kind": "lock"}) == 0


async def test_disconnect_while_model_is_streaming(client: AsyncClient, adb: AsyncDatabase[Doc], use_llm: Any) -> None:
    use_llm(
        ScriptedProvider(
            {SLOW: [(Say(("Phần đầu. Gọi 0901234567 ", "phần hai ", "phần ba"), delay=0.5),)]}, default=None
        )
    )
    sv = await make_student(client, adb)
    await run_until_disconnect(sv, block_send_after_delta=False)
    await assert_stopped_and_free(adb, sv)
    # Câu kế tiếp hỏi được NGAY
    res = await sv.api.raw("POST", "/me/assistant/messages", {"text": "câu tiếp", "clientId": str(uuid.uuid4())})
    assert res.status_code == 200 and parse_ndjson(res.content)[-1]["t"] == "done"


async def test_disconnect_while_parked_at_yield(client: AsyncClient, adb: AsyncDatabase[Doc], use_llm: Any) -> None:
    use_llm(ScriptedProvider({SLOW: [(Say(("Phần đầu. ", "phần hai ", "phần ba"), delay=0.05),)]}, default=None))
    sv = await make_student(client, adb)
    await run_until_disconnect(sv, block_send_after_delta=True)
    await assert_stopped_and_free(adb, sv)  # dọn dẹp NGAY khi response kết thúc, không chờ bộ gom rác


async def test_response_never_started_releases_lock_and_refunds(
    client: AsyncClient, adb: AsyncDatabase[Doc], use_llm: Any
) -> None:
    """Review L3: hủy NGAY lúc gửi `http.response.start` → luồng chưa từng chạy → vẫn nhả khóa + hoàn lượt SV."""
    from app.assistant import quota
    from tests.assistant.conftest import api_now

    use_llm(ScriptedProvider({SLOW: [(Say(("x",)),)]}))
    sv = await make_student(client, adb)
    payload = json.dumps({"text": SLOW, "clientId": str(uuid.uuid4())}).encode()
    asked = False

    async def receive() -> dict[str, Any]:
        nonlocal asked
        if not asked:
            asked = True
            return {"type": "http.request", "body": payload, "more_body": False}
        await anyio.sleep_forever()
        return {"type": "http.disconnect"}

    async def send(message: dict[str, Any]) -> None:
        if message["type"] == "http.response.start" and message["status"] == 200:
            raise OSError("trình duyệt đã đóng")

    with anyio.fail_after(10):
        try:
            await app(scope(sv), receive, send)  # type: ignore[arg-type]
        except Exception:
            pass  # lỗi gửi nổi lên tới máy chủ ASGI — chỉ kiểm dọn dẹp
    assert await adb["assistant_usage"].count_documents({"kind": "lock"}) == 0
    assert await quota.used_today(adb, sv.uid, api_now()) == 0
