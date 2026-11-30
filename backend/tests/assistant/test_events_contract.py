"""Hợp đồng sự kiện NDJSON dùng chung TS ↔ Python: `fixtures/events.ndjson` (vitest P4 đọc CHÍNH tệp này)."""

import json
import uuid
from typing import Any

from httpx import AsyncClient
from pymongo.asynchronous.database import AsyncDatabase

from app.assistant.llm import Call, Say, ScriptedProvider
from app.assistant.schemas import validate_event
from app.core.db import Doc
from tests.assistant.conftest import FIXTURES, make_student, parse_ndjson


def test_fixture_lines_follow_contract() -> None:
    lines = (FIXTURES / "events.ndjson").read_text(encoding="utf-8").splitlines()
    events = [json.loads(x) for x in lines if x.strip()]
    assert {e["t"] for e in events} == {"start", "status", "delta", "done", "error"}
    for e in events:
        validate_event(e)


async def test_emitted_events_follow_contract(client: AsyncClient, adb: AsyncDatabase[Doc], use_llm: Any) -> None:
    use_llm(ScriptedProvider({}, default=[(Call("get_guide", {"query": "danh sách chờ"}),), (Say(("a", "b")),)]))
    sv = await make_student(client, adb)
    res = await sv.api.raw("POST", "/me/assistant/messages", {"text": "hỏi", "clientId": str(uuid.uuid4())})
    for e in parse_ndjson(res.content):
        validate_event(e)
