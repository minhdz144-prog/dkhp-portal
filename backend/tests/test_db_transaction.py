from typing import Any

import pytest
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.database import AsyncDatabase

from app.core.db import with_transaction


async def test_transaction_rolls_back_on_error(db_test: AsyncDatabase) -> None:
    col = db_test["zz_tx"]
    await col.delete_many({})
    await col.insert_one({"seed": True})  # tạo collection trước (an toàn cho mọi phiên bản server)

    async def fn(s: AsyncClientSession) -> None:
        await col.insert_one({"a": 1}, session=s)
        await col.insert_one({"a": 2}, session=s)
        raise RuntimeError("lỗi giữa chừng")

    with pytest.raises(RuntimeError):
        await with_transaction(fn)
    assert await col.count_documents({"a": {"$exists": True}}) == 0


async def test_transaction_commits_and_returns_value(db_test: AsyncDatabase) -> None:
    col = db_test["zz_tx"]
    await col.delete_many({})

    async def fn(s: AsyncClientSession) -> int:
        await col.insert_one({"a": 1}, session=s)
        await col.insert_one({"a": 2}, session=s)
        return 2

    assert await with_transaction(fn) == 2
    assert await col.count_documents({}) == 2


async def test_duplicate_data_does_not_block_startup(db_test: Any) -> None:
    """Review T6.05: dữ liệu CŨ trùng tên đăng nhập (DB khác, chưa dọn) → `ensure_indexes` ghi log, KHÔNG ném lỗi
    (FastAPI vẫn khởi động, đăng nhập vẫn chạy); các index khác vẫn được tạo."""
    from app.core import db as core_db
    from app.repositories.indexes import ensure_indexes

    other = core_db.get_client()[f"{db_test.name}_idx"]
    try:
        await other["user"].insert_many([{"username": "trung", "email": "a@x"}, {"username": "trung", "email": "b@x"}])
        await ensure_indexes(other)  # không ném lỗi
        names = {i["name"] for i in await (await other["user"].list_indexes()).to_list()}
        assert "username_1" not in names and "email_1" in names
    finally:
        for col in await other.list_collection_names():
            await other.drop_collection(col)
