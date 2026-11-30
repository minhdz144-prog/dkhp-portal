"""Kiểu và tiện ích dùng chung cho mọi schema/service."""

import math
from datetime import UTC, datetime
from typing import Any

from bson import ObjectId
from pydantic import BaseModel

from app.domain.js import js_escape_regex


def iso_js(dt: datetime) -> str:
    """Định dạng giống `Date.prototype.toISOString()` của JS: `2026-11-11T03:00:00.000Z`.

    (Python mặc định ra `+00:00` và micro giây → golden master/so sánh chuỗi phía FE sẽ lệch.)
    Ngày giờ không có múi giờ được coi là UTC (Mongo lưu UTC).
    """
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=UTC)
    dt = dt.astimezone(UTC)
    return dt.strftime("%Y-%m-%dT%H:%M:%S.") + f"{dt.microsecond // 1000:03d}Z"


def to_object_id(value: str | None) -> ObjectId | None:
    """Chuỗi id → ObjectId; id sai định dạng → None (service trả NOT_FOUND như bản TS)."""
    if not value or not ObjectId.is_valid(value):
        return None
    return ObjectId(value)


def paginated(items: list[Any], total: int, page: int, page_size: int) -> dict[str, Any]:
    """Cùng dạng `Paginated<T>` của bản TS: `pageCount = max(1, ceil(total / pageSize))`."""
    return {
        "items": items,
        "total": total,
        "page": page,
        "pageSize": page_size,
        "pageCount": max(1, math.ceil(total / page_size)),
    }


def regex_ci(q: str) -> dict[str, str]:
    """Điều kiện `$regex` không phân biệt hoa thường, chuỗi đã escape như bản TS (chống ReDoS / truy vấn sai)."""
    return {"$regex": js_escape_regex(q), "$options": "i"}


class Paginated[T](BaseModel):
    items: list[T]
    total: int
    page: int
    pageSize: int
    pageCount: int
