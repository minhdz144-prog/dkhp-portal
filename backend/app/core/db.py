"""Kết nối MongoDB dùng chung — 1 `AsyncMongoClient` cho mỗi tiến trình (giống cache `globalThis` của bản TS).

`tz_aware=True`: ngày giờ đọc ra là `datetime` có múi giờ UTC → không lẫn giờ máy chủ.
"""

from collections.abc import Awaitable, Callable
from typing import Any

from pymongo import AsyncMongoClient
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.database import AsyncDatabase

from app.core.config import settings

type Doc = dict[str, Any]

_client: AsyncMongoClient[Doc] | None = None


def get_client() -> AsyncMongoClient[Doc]:
    global _client
    if _client is None:
        _client = AsyncMongoClient(
            settings.mongodb_uri,
            tz_aware=True,
            serverSelectionTimeoutMS=10_000,
            appname="lo-trinh-api",
        )
    return _client


def main_db_name() -> str:
    if settings.mongodb_db:
        return settings.mongodb_db
    return get_client().get_default_database(default="dkhp").name


def get_database() -> AsyncDatabase[Doc]:
    return get_client()[main_db_name()]


async def close_client() -> None:
    global _client
    if _client is not None:
        await _client.close()
        _client = None


async def with_transaction[T](fn: Callable[[AsyncClientSession], Awaitable[T]]) -> T:
    """Chạy `fn` trong 1 transaction (cần replica set — Atlas có sẵn).

    ⚠ Driver có thể CHẠY LẠI `fn` khi gặp TransientTransactionError / lỗi commit không rõ kết quả
    → `fn` phải idempotent: KHÔNG giữ chỗ, KHÔNG gửi thông báo bên trong (làm ở ngoài, sau commit).
    Mọi truy vấn bên trong PHẢI truyền `session=s` và chạy TUẦN TỰ (không `asyncio.gather`).
    """
    async with get_client().start_session() as s:
        return await s.with_transaction(fn)
