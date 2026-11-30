"""Route `/me/assistant/*` (ngoài luồng hỏi): trạng thái, đồng ý, lịch sử, 👍/👎 — luôn lọc theo SV của PHIÊN.

401/403 cho mọi route mới đã được `tests/test_rbac_sweep.py` tự rà (route dưới `/me`).
"""

import uuid
from typing import Any

from httpx import AsyncClient
from pymongo.asynchronous.database import AsyncDatabase

from app.assistant.llm import Say, ScriptedProvider
from app.core.config import settings
from app.core.db import Doc
from tests.assistant.conftest import StudentApi, make_student, parse_ndjson


async def ask(sv: StudentApi, text: str, conversation_id: str | None = None) -> list[dict[str, Any]]:
    payload: dict[str, Any] = {"text": text, "clientId": str(uuid.uuid4())}
    if conversation_id:
        payload["conversationId"] = conversation_id
    res = await sv.api.raw("POST", "/me/assistant/messages", payload)
    assert res.status_code == 200, res.text
    return parse_ndjson(res.content)


async def test_status_and_consent_flow(client: AsyncClient, adb: AsyncDatabase[Doc]) -> None:
    sv = await make_student(client, adb, consent=False)
    st = (await sv.api.call("GET", "/me/assistant/status"))["data"]
    assert st["enabled"] is True
    assert st["consent"] == {"granted": False, "version": None, "current": settings.ai_consent_version}
    assert st["quota"] == {"usedToday": 0, "perDay": settings.ai_user_per_day, "globalExhausted": False}

    # thiếu ô 18+ → 422 (Pydantic), không ghi gì
    res = await sv.api.raw("POST", "/me/assistant/consent", {"version": settings.ai_consent_version})
    assert res.status_code == 422
    res = await sv.api.raw(
        "POST", "/me/assistant/consent", {"version": settings.ai_consent_version, "ageConfirmed": False}
    )
    assert res.status_code == 422
    # nội dung đồng ý đã đổi (trang cũ) → phải tải lại
    old = await sv.api.raw("POST", "/me/assistant/consent", {"version": "2020-01-v0", "ageConfirmed": True})
    assert old.status_code == 409 and old.json()["code"] == "AI_CONSENT_OUTDATED"
    assert await adb["assistant_consents"].count_documents({"_id": sv.uid}) == 0

    ok = await sv.api.call(
        "POST", "/me/assistant/consent", {"version": settings.ai_consent_version, "ageConfirmed": True}
    )
    assert ok["ok"] is True
    st = (await sv.api.call("GET", "/me/assistant/status"))["data"]
    assert st["consent"]["granted"] is True and st["consent"]["version"] == settings.ai_consent_version

    res = await sv.api.raw("DELETE", "/me/assistant/consent?deleteHistory=false")
    assert res.status_code == 200
    assert (await sv.api.call("GET", "/me/assistant/status"))["data"]["consent"]["granted"] is False


async def test_history_list_open_delete(client: AsyncClient, adb: AsyncDatabase[Doc], use_llm: Any) -> None:
    use_llm(ScriptedProvider({}, default=[(Say(("đáp",)),)]))
    sv = await make_student(client, adb)
    other = await make_student(client, adb)
    first = await ask(sv, "Câu hỏi đầu tiên rất dài " + "x" * 80)
    cid = first[0]["conversationId"]
    await ask(sv, "câu thứ hai", cid)
    second_conv = (await ask(sv, "cuộc khác"))[0]["conversationId"]
    theirs = (await ask(other, "của người khác"))[0]["conversationId"]

    lst = (await sv.api.call("GET", "/me/assistant/conversations"))["data"]
    assert [c["id"] for c in lst] == [second_conv, cid]  # mới nhất trước, không có của người khác
    assert lst[1]["turns"] == 2 and len(lst[1]["title"]) <= 60

    conv = (await sv.api.call("GET", f"/me/assistant/conversations/{cid}"))["data"]
    assert [m["role"] for m in conv["messages"]] == ["user", "assistant", "user", "assistant"]
    assert conv["messages"][1]["status"] == "done" and "userId" not in conv

    # của người khác / id rác → NOT_FOUND (không lộ là có tồn tại)
    for bad in (theirs, "khong-phai-id"):
        res = await sv.api.raw("GET", f"/me/assistant/conversations/{bad}")
        assert res.status_code == 404 and res.json()["code"] == "NOT_FOUND"
    res = await sv.api.raw("DELETE", f"/me/assistant/conversations/{theirs}")
    assert res.status_code == 404
    assert await adb["assistant_conversations"].count_documents({"userId": other.uid}) == 1

    assert (await sv.api.raw("DELETE", f"/me/assistant/conversations/{cid}")).status_code == 200
    assert [c["id"] for c in (await sv.api.call("GET", "/me/assistant/conversations"))["data"]] == [second_conv]
    assert (await sv.api.raw("DELETE", "/me/assistant/conversations")).status_code == 200
    assert (await sv.api.call("GET", "/me/assistant/conversations"))["data"] == []
    assert await adb["assistant_conversations"].count_documents({"userId": other.uid}) == 1


async def test_rating(client: AsyncClient, adb: AsyncDatabase[Doc], use_llm: Any) -> None:
    use_llm(ScriptedProvider({}, default=[(Say(("đáp",)),)]))
    sv = await make_student(client, adb)
    other = await make_student(client, adb)
    events = await ask(sv, "câu")
    mid, cid = events[-1]["messageId"], events[0]["conversationId"]
    path = f"/me/assistant/messages/{mid}/rating"

    assert (await sv.api.raw("PUT", path, {"value": 1})).status_code == 200
    assert (await sv.api.raw("PUT", path, {"value": 0})).status_code == 200
    assert (await sv.api.raw("PUT", path, {"value": -1, "reason": "wrong_data"})).status_code == 200
    conv = (await sv.api.call("GET", f"/me/assistant/conversations/{cid}"))["data"]
    assert conv["messages"][1]["rating"] == {"value": -1, "reason": "wrong_data"}

    assert (await sv.api.raw("PUT", path, {"value": -1, "reason": "toi-ghet"})).status_code == 422
    assert (await sv.api.raw("PUT", path, {"value": 2})).status_code == 422
    res = await other.api.raw("PUT", path, {"value": 1})
    assert res.status_code == 404 and res.json()["code"] == "NOT_FOUND"
    # tin của chính người hỏi (vai trò user) không chấm được
    user_mid = conv["messages"][0]["id"]
    assert (await sv.api.raw("PUT", f"/me/assistant/messages/{user_mid}/rating", {"value": 1})).status_code == 404


async def test_validation_of_question(client: AsyncClient, adb: AsyncDatabase[Doc], use_llm: Any) -> None:
    use_llm(ScriptedProvider({}, default=[(Say(("đáp",)),)]))
    sv = await make_student(client, adb)
    for payload in (
        {"text": "", "clientId": str(uuid.uuid4())},
        {"text": "   ", "clientId": str(uuid.uuid4())},
        {"text": "x" * 2001, "clientId": str(uuid.uuid4())},
        {"text": "😀" * 1001, "clientId": str(uuid.uuid4())},  # 2.002 đơn vị UTF-16 như JS
        {"text": "hỏi", "clientId": "khong-phai-uuid"},
        {"text": "hỏi", "clientId": str(uuid.uuid4()), "extra": 1},
    ):
        res = await sv.api.raw("POST", "/me/assistant/messages", payload)
        assert res.status_code == 422, payload
    ok = await sv.api.raw("POST", "/me/assistant/messages", {"text": "x" * 2000, "clientId": str(uuid.uuid4())})
    assert ok.status_code == 200


async def test_write_without_internal_key_is_blocked(anon_client: AsyncClient) -> None:
    res = await anon_client.post("/me/assistant/messages", json={"text": "x", "clientId": str(uuid.uuid4())})
    assert res.status_code == 403 and res.json()["code"] == "FORBIDDEN"


async def test_disabled_provider(client: AsyncClient, adb: AsyncDatabase[Doc], use_llm: Any) -> None:
    use_llm(None)  # AI_PROVIDER=off
    sv = await make_student(client, adb)
    res = await sv.api.raw("POST", "/me/assistant/messages", {"text": "hỏi", "clientId": str(uuid.uuid4())})
    assert res.status_code == 503 and res.json()["code"] == "AI_DISABLED"
    assert (await sv.api.call("GET", "/me/assistant/status"))["data"]["enabled"] is False
