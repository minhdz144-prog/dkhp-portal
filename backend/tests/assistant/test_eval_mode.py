"""Chế độ ĐÁNH GIÁ (P6): bỏ đồng ý + hạn mức theo SV, nhưng VẪN trừ lượt gọi toàn hệ thống (bộ đếm thấy lượt dùng thật),
tắt model dự phòng (số liệu không lẫn 2 model), ghi công cụ + tham số + số đo; hội thoại ở `MemoryRepo`
(không ghi DB)."""

import uuid
from datetime import UTC, datetime
from typing import Any

from pymongo.asynchronous.database import AsyncDatabase

from app.assistant import orchestrator, quota
from app.assistant.llm import Call, LlmRequest, Say, ScriptedProvider
from app.assistant.repo import MemoryRepo
from app.assistant.schemas import AskBody
from app.core.db import Doc
from tests.assistant.conftest import Scene


async def run_eval(adb: AsyncDatabase[Doc], scene: Scene, provider: Any, text: str) -> dict[str, Any]:
    body = AskBody(text=text, clientId=str(uuid.uuid4()))
    turn = await orchestrator.prepare(adb, scene.actor, body, scene.world.now, provider, MemoryRepo(), mode="eval")
    assert isinstance(turn, orchestrator.Turn)
    turn.trace = {}
    events = [e async for e in orchestrator.stream_turn(turn)]
    return {"events": events, "trace": turn.trace, "turn": turn}


async def global_calls(db: AsyncDatabase[Doc]) -> int:
    return sum(d["count"] for d in await db["assistant_usage"].find({"kind": "global_day"}).to_list())


async def test_eval_mode_skips_student_limits_but_charges_global(adb: AsyncDatabase[Doc], scene: Scene) -> None:
    log: list[LlmRequest] = []
    q = "Mình còn thiếu bao nhiêu tín chỉ?"
    provider = ScriptedProvider(
        {q: [(Call("get_curriculum_progress"),), (Say(("Còn {remainingCredits} tín chỉ.",)),)]}, log=log
    )
    # SV chưa đồng ý (scene không có bản ghi đồng ý) — chế độ đánh giá vẫn chạy
    out = await run_eval(adb, scene, provider, q)
    assert out["events"][-1]["t"] == "done" and "27" in out["events"][-1]["text"]
    uid = out["turn"].uid
    assert await quota.used_today(adb, uid, datetime.now(UTC)) == 0  # không trừ lượt SV
    assert await adb["assistant_usage"].count_documents({"kind": "lock"}) == 0
    assert await global_calls(adb) == 2  # mỗi request tới model vẫn trừ lượt toàn hệ thống
    assert all(r.allow_fallback is False for r in log)  # không dùng model dự phòng
    tr = out["trace"]
    assert tr["tools"] == [("get_curriculum_progress", {})]
    assert (tr["model"], tr["calls"], tr["status"], tr["errorCode"]) == ("fake-model", 2, "done", None)
    assert await adb["assistant_conversations"].count_documents({}) == 0  # MemoryRepo
