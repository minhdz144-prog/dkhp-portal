"""Kho hội thoại (review M2): cuộc vừa tạo mà lượt hỏi bị dừng NGAY (chưa kịp lưu câu hỏi) vẫn tự hết hạn và không hiện
trong danh sách; `MemoryRepo` (bộ đánh giá) hành xử như `DbRepo`."""

from datetime import UTC, datetime, timedelta

import pytest
from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase

from app.assistant.repo import DbRepo, MemoryRepo
from app.core.db import Doc

NOW = datetime(2026, 11, 21, 3, 0, tzinfo=UTC)


@pytest.mark.parametrize("kind", ["db", "memory"])
async def test_empty_conversation_expires_and_is_hidden(adb: AsyncDatabase[Doc], kind: str) -> None:
    repo = DbRepo(adb) if kind == "db" else MemoryRepo()
    uid = ObjectId()
    cid = await repo.create(uid, "câu hỏi đã che số", NOW, 180)
    doc = await repo.get_owned(uid, cid)
    assert doc is not None and doc["expiresAt"] == NOW + timedelta(days=180)
    assert await repo.list_owned(uid) == []
    await repo.start_turn(
        uid, cid, {"id": "u", "role": "user", "text": "q", "clientId": "c"}, {"id": "a", "role": "assistant"}, NOW, 180
    )
    assert [r["turns"] for r in await repo.list_owned(uid)] == [1]
    assert await repo.get_owned(ObjectId(), cid) is None  # người khác không đọc được
