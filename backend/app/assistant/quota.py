"""Hạn mức nhiều tầng của Trợ lý AI — collection `assistant_usage` (TTL `expiresAt`, KHÔNG nằm trong WIPE của seed).

Đơn vị đúng như Google tính (red team #3): hạn mức gói miễn phí đếm theo **số request** của PROJECT (RPM + RPD, đặt
lại lúc nửa đêm giờ Mỹ Thái Bình Dương = 15:00 giờ VN mùa đông) — 1 câu hỏi có thể tốn tới 4 request (vòng công cụ).

  acquire()            gọi SAU kiểm tra rẻ, trước khi gọi model: công tắc → cờ hết ngày → đếm toàn hệ thống (CHỈ ĐỌC)
                       → khóa có chủ (1 câu đang chạy / SV) → lượt/phút SV → lượt/ngày SV (ngày giờ VN)
  charge_model_call()  TRƯỚC MỖI request tới model: đếm phút + ngày toàn hệ thống
  mark_exhausted()     Google báo hết ngày (429-ngày) → mọi câu sau trả ngay tới lúc Google đặt lại
  release(token)       chỉ nhả khóa của CHÍNH lượt mình (lượt cũ dọn dẹp muộn không xóa khóa của lượt mới)

Đếm có trần nguyên tử = `core/counters.bump` (red team #5; tách ra dùng chung ở T11.02). Document nóng: lưu lượng ≤ vài
trăm/ngày.
"""

import math
import secrets
from dataclasses import dataclass
from datetime import UTC, datetime, time, timedelta
from typing import Any, Literal
from zoneinfo import ZoneInfo

from bson import ObjectId
from pymongo import ReturnDocument
from pymongo.asynchronous.collection import AsyncCollection
from pymongo.asynchronous.database import AsyncDatabase
from pymongo.errors import DuplicateKeyError

from app.core.config import Settings, effective_ai_provider, settings
from app.core.counters import bump as _bump
from app.core.counters import vn_day as _vn_day
from app.core.db import Doc

type QuotaCode = Literal["AI_DISABLED", "AI_BUSY", "AI_RATE_LIMITED", "AI_USER_DAILY_LIMIT", "AI_GLOBAL_DAILY_LIMIT"]

GOOGLE_TZ = ZoneInfo("America/Los_Angeles")  # Google đặt lại RPD lúc nửa đêm giờ Thái Bình Dương
MINUTE = timedelta(seconds=60)


@dataclass(frozen=True)
class Ok:
    token: str


@dataclass(frozen=True)
class Fail:
    code: QuotaCode
    retry_after: int | None = None  # giây


def _col(db: AsyncDatabase[Doc]) -> AsyncCollection[Doc]:
    return db["assistant_usage"]


def _secs(delta: timedelta) -> int:
    return max(1, math.ceil(delta.total_seconds()))


def _google_day(now: datetime) -> tuple[str, datetime]:
    """Khóa ngày theo giờ Google đặt lại hạn mức + lúc đặt lại kế tiếp (UTC, đúng cả giờ mùa hè)."""
    d = now.astimezone(GOOGLE_TZ).date()
    return d.isoformat(), datetime.combine(d + timedelta(days=1), time(0), tzinfo=GOOGLE_TZ).astimezone(UTC)


async def _enabled(db: AsyncDatabase[Doc], s: Settings) -> bool:
    if effective_ai_provider(s) == "off":
        return False
    switch = await _col(db).find_one({"_id": "switch"})
    return switch is None or bool(switch.get("enabled", True))


async def _global_block(db: AsyncDatabase[Doc], now: datetime, s: Settings) -> Fail | None:
    """Toàn hệ thống đã hết ngày (cờ từ Google hoặc bộ đếm của mình) — CHỈ ĐỌC."""
    key, reset = _google_day(now)
    flag = await _col(db).find_one({"_id": "exhausted"})
    if flag is not None and flag["until"] > now:
        return Fail("AI_GLOBAL_DAILY_LIMIT", _secs(flag["until"] - now))
    day = await _col(db).find_one({"_id": f"gday:{key}"})
    if day is not None and day.get("count", 0) >= s.ai_global_calls_per_day:
        return Fail("AI_GLOBAL_DAILY_LIMIT", _secs(reset - now))
    return None


async def acquire(db: AsyncDatabase[Doc], user_id: ObjectId, now: datetime, s: Settings = settings) -> Ok | Fail:
    if not await _enabled(db, s):
        return Fail("AI_DISABLED")
    blocked = await _global_block(db, now, s)
    if blocked is not None:
        return blocked  # trước khóa + trước đếm SV → SV không mất lượt khi cả hệ thống đã hết
    col = _col(db)
    token = secrets.token_urlsafe(16)
    try:
        # Khóa CÓ CHỦ, tự lành: lấy được khi chưa có HOẶC đã quá hạn (không chờ TTL monitor ~60 s); còn hạn → E11000
        await col.find_one_and_update(
            {"_id": f"lock:{user_id}", "expiresAt": {"$lt": now}},
            {
                "$set": {
                    "kind": "lock",
                    "userId": user_id,
                    "token": token,
                    "expiresAt": now + timedelta(seconds=s.ai_lock_ttl_s),
                }
            },
            upsert=True,
            return_document=ReturnDocument.AFTER,
        )
    except DuplicateKeyError:
        return Fail("AI_BUSY")

    # Lượt/phút: GHI rồi ĐẾM (gồm chính lượt này); vượt → xóa lượt vừa ghi (hỏi lại không bị phạt thêm)
    ins = await col.insert_one({"kind": "user_minute", "userId": user_id, "at": now, "expiresAt": now + 2 * MINUTE})
    window = (
        await col.find({"kind": "user_minute", "userId": user_id, "at": {"$gt": now - MINUTE}}, {"at": 1})
        .sort("at", 1)
        .to_list()
    )
    if len(window) > s.ai_user_per_minute:
        await col.delete_one({"_id": ins.inserted_id})
        await release(db, user_id, token)
        return Fail("AI_RATE_LIMITED", _secs(window[0]["at"] + MINUTE - now))

    key, day_end = _vn_day(now)
    on_insert = {"kind": "user_day", "userId": user_id, "day": key, "expiresAt": day_end + timedelta(days=1)}
    if not await _bump(col, f"uday:{user_id}:{key}", s.ai_user_per_day, on_insert):
        await release(db, user_id, token)
        return Fail("AI_USER_DAILY_LIMIT", _secs(day_end - now))
    return Ok(token)


async def charge_model_call(db: AsyncDatabase[Doc], now: datetime, s: Settings = settings) -> Fail | None:
    """Trừ 1 lượt gọi model toàn hệ thống (phút + ngày). `None` = được gọi."""
    col = _col(db)
    flag = await col.find_one({"_id": "exhausted"})
    if flag is not None and flag["until"] > now:
        return Fail("AI_GLOBAL_DAILY_LIMIT", _secs(flag["until"] - now))
    # Phút: CỬA SỔ TRƯỢT 60 s (review L2 — cửa sổ cố định cho lọt tới 2× trần trong 60 s liên tiếp quanh mốc phút).
    # Ghi rồi đếm (gồm chính lượt này); vượt → xóa lượt vừa ghi (đua nhau thì cùng bị từ chối — thà chặn thừa).
    ins = await col.insert_one({"kind": "global_call", "userId": None, "at": now, "expiresAt": now + 2 * MINUTE})
    window = (
        await col.find({"kind": "global_call", "userId": None, "at": {"$gt": now - MINUTE}}, {"at": 1})
        .sort("at", 1)
        .to_list()
    )
    if len(window) > s.ai_global_calls_per_minute:
        await col.delete_one({"_id": ins.inserted_id})
        return Fail("AI_RATE_LIMITED", _secs(window[0]["at"] + MINUTE - now))
    key, reset = _google_day(now)
    day_doc = {"kind": "global_day", "expiresAt": reset + timedelta(days=1)}
    if not await _bump(col, f"gday:{key}", s.ai_global_calls_per_day, day_doc):
        await col.delete_one({"_id": ins.inserted_id})
        return Fail("AI_GLOBAL_DAILY_LIMIT", _secs(reset - now))
    return None


async def refund_user_day(db: AsyncDatabase[Doc], user_id: ObjectId, now: datetime) -> None:
    """Hoàn 1 lượt ngày của SV (lượt gọi đầu tiên của câu bị toàn hệ thống từ chối → câu đó chưa tốn gì)."""
    key, _ = _vn_day(now)
    await _col(db).update_one({"_id": f"uday:{user_id}:{key}", "count": {"$gt": 0}}, {"$inc": {"count": -1}})


async def mark_exhausted(db: AsyncDatabase[Doc], now: datetime) -> None:
    _, reset = _google_day(now)
    await _col(db).update_one(
        {"_id": "exhausted"}, {"$set": {"kind": "flag", "until": reset, "expiresAt": reset}}, upsert=True
    )


async def release(db: AsyncDatabase[Doc], user_id: ObjectId, token: str) -> bool:
    res = await _col(db).delete_one({"_id": f"lock:{user_id}", "token": token})
    return res.deleted_count == 1


async def used_today(db: AsyncDatabase[Doc], user_id: ObjectId, now: datetime) -> int:
    key, _ = _vn_day(now)
    doc = await _col(db).find_one({"_id": f"uday:{user_id}:{key}"})
    return int(doc["count"]) if doc else 0


async def read_status(
    db: AsyncDatabase[Doc], user_id: ObjectId, now: datetime, s: Settings = settings
) -> dict[str, Any]:
    return {
        "enabled": await _enabled(db, s),
        "usedToday": await used_today(db, user_id, now),
        "perDay": s.ai_user_per_day,
        "globalExhausted": await _global_block(db, now, s) is not None,
    }


async def set_switch(db: AsyncDatabase[Doc], enabled: bool) -> None:
    """Công tắc trong DB (ngày bảo vệ: `testkit assistant-switch off`) — không cần deploy lại."""
    await _col(db).update_one({"_id": "switch"}, {"$set": {"kind": "switch", "enabled": enabled}}, upsert=True)
