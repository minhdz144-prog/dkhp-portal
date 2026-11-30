"""Bộ đếm có trần NGUYÊN TỬ dùng chung (T11.02 — tách từ `assistant/quota.py`).

Không đếm-rồi-ghi: `$setOnInsert` (tạo bộ đếm, E11000 do 2 lượt đầu đua nhau → bỏ qua) rồi `$inc` CÓ ĐIỀU KIỆN
`count < trần` (KHÔNG upsert) → không bao giờ vượt trần, không báo "hết" giả.

`usage_counters` = collection bộ đếm chung (xuất dữ liệu; quên mật khẩu): `_id` = khóa có nghĩa, `expiresAt` THEO TỪNG
KHÓA (TTL) — KHÔNG nằm trong WIPE của seed (seed lại không được làm mới hạn mức). Trợ lý AI có collection riêng.
"""

from datetime import UTC, datetime, time, timedelta
from typing import Any

from pymongo.asynchronous.collection import AsyncCollection
from pymongo.asynchronous.database import AsyncDatabase
from pymongo.errors import DuplicateKeyError

from app.core.db import Doc
from app.domain.datetime_vn import VN_TZ

COLLECTION = "usage_counters"


def vn_day(now: datetime) -> tuple[str, datetime]:
    """Khóa ngày giờ VN + lúc hết ngày (UTC)."""
    d = now.astimezone(VN_TZ).date()
    return d.isoformat(), datetime.combine(d + timedelta(days=1), time(0), tzinfo=VN_TZ).astimezone(UTC)


async def bump(col: AsyncCollection[Doc], _id: str, cap: int, on_insert: dict[str, Any]) -> bool:
    """+1 nếu còn dưới trần (nguyên tử). Lần đầu tạo bộ đếm đua nhau: E11000 = đã có người tạo, KHÔNG phải "hết"."""
    try:
        await col.update_one({"_id": _id}, {"$setOnInsert": {"count": 0, **on_insert}}, upsert=True)
    except DuplicateKeyError:
        pass
    doc = await col.find_one_and_update({"_id": _id, "count": {"$lt": cap}}, {"$inc": {"count": 1}})
    return doc is not None


async def hit(db: AsyncDatabase[Doc], key: str, cap: int, expires_at: datetime) -> bool:
    """1 lượt của `key` trong `usage_counters`; `False` = đã đủ `cap` lượt."""
    return await bump(db[COLLECTION], key, cap, {"expiresAt": expires_at})
