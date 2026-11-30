"""Thông báo cá nhân (T4.07) — bản Python của `src/server/services/notification.service.ts` (phần GHI).

`notify` là "cố gắng hết sức": gọi SAU khi thao tác chính đã thành công (ngoài transaction); lỗi chỉ ghi log,
KHÔNG BAO GIỜ làm hỏng thao tác chính (đăng ký thành công mà không tạo được thông báo vẫn là đăng ký thành công).
Phần ĐỌC (`list_my_notifications`, đánh dấu đã đọc) chuyển ở phase 4.
"""

import logging
from collections.abc import Iterable
from datetime import datetime
from typing import Any, Literal

from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase

from app.core.db import Doc
from app.core.result import err, ok
from app.schemas.common import iso_js, to_object_id

logger = logging.getLogger("lo_trinh")

type NotificationType = Literal[
    "enrollment.registered",
    "enrollment.cancelled",
    "enrollment.promoted",
    "waitlist.skipped",
    "grade.published",
    "account.password_reset",  # đúng tên trong NOTIFICATION_TYPES (src/types/enums.ts)
    "account.contact_changed",
    "allocation.result",  # Gđ 12: kết quả đợt nguyện vọng — ghi TRONG transaction đánh dấu SV đã ghi xong (đúng 1)
    "class.cancelled",  # Gđ 13: PĐT hủy lớp — SV đã đăng ký / đang chờ + GV, ghi TRONG transaction dọn (đúng 1)
    "payment.paid",  # Gđ 14: đã nhận học phí — ghi CÙNG transaction xác nhận (đúng 1)
    "tuition.refunded",  # Gđ 14: PĐT đánh dấu đã hoàn tay phần thừa
]
NOTIFICATION_TYPES: frozenset[str] = frozenset(NotificationType.__value__.__args__)


def safe_href(href: str | None) -> str | None:
    """Chỉ nhận đường dẫn nội bộ (chặn chuyển hướng ra ngoài / `javascript:` nếu dữ liệu bị chèn)."""
    return href if href and href.startswith("/") and not href.startswith("//") else None


async def list_my_notifications(db: AsyncDatabase[Doc], user_id: str, limit: int = 20) -> dict[str, Any]:
    """Thông báo của CHÍNH người gọi (lọc theo userId của phiên — không đọc được của người khác)."""
    oid = to_object_id(user_id)
    if oid is None:
        return {"items": [], "unread": 0}
    docs = (
        await db["notifications"].find({"userId": oid}).sort("createdAt", -1).limit(min(max(limit, 1), 100)).to_list()
    )
    unread = await db["notifications"].count_documents({"userId": oid, "readAt": None})
    return {
        "unread": unread,
        "items": [
            {
                "id": str(d["_id"]),
                "type": d["type"],
                "title": d["title"],
                "body": d.get("body") or "",
                "href": d.get("href"),
                "read": d.get("readAt") is not None,
                "createdAt": iso_js(d["createdAt"]),
            }
            for d in docs
        ],
    }


async def mark_notifications_read(
    db: AsyncDatabase[Doc], user_id: str, ids: list[str] | None, now: datetime
) -> dict[str, Any]:
    """Đánh dấu đã đọc: `ids` cụ thể, hoặc tất cả khi rỗng. Chỉ tác động thông báo CỦA CHÍNH người gọi (chống IDOR)."""
    oid = to_object_id(user_id)
    if oid is None:
        return err("Phiên đăng nhập không hợp lệ.", "UNAUTHENTICATED")
    flt: Doc = {"userId": oid, "readAt": None}
    if ids:
        flt["_id"] = {"$in": [x for x in (to_object_id(i) for i in ids) if x is not None]}
    res = await db["notifications"].update_many(flt, {"$set": {"readAt": now}})
    return ok({"updated": res.modified_count})


def notification_doc(
    user_id: ObjectId, type_: NotificationType, title: str, now: datetime, body: str = "", href: str | None = None
) -> Doc:
    """Cùng cấu trúc document Mongoose tạo (title/body đã trim). Dùng khi phải ghi TRONG transaction của thao tác."""
    return {
        "userId": user_id,
        "type": type_,
        "title": title.strip()[:200],
        "body": body.strip()[:1000],
        "href": safe_href(href),
        "readAt": None,
        "createdAt": now,
    }


async def notify(
    db: AsyncDatabase[Doc],
    user_ids: Iterable[str | ObjectId],
    type_: NotificationType,
    title: str,
    now: datetime,
    body: str = "",
    href: str | None = None,
) -> int:
    """Gửi 1 thông báo cho nhiều người (ghi theo lô). Không ném lỗi. Trả số thông báo đã tạo."""
    if type_ not in NOTIFICATION_TYPES:  # như enum của Mongoose: loại lạ → không ghi (bản TS trả 0)
        logger.error("[notify] loại thông báo không hợp lệ: %r", type_)
        return 0
    try:
        ids: list[ObjectId] = []
        for raw in dict.fromkeys(str(u) for u in user_ids):  # bỏ trùng, giữ thứ tự
            oid = to_object_id(raw)
            if oid is not None:
                ids.append(oid)
        if not ids:
            return 0
        docs = [notification_doc(oid, type_, title, now, body, href) for oid in ids]
        res = await db["notifications"].insert_many(docs, ordered=False)
        return len(res.inserted_ids)
    except Exception:
        logger.exception("[notify] không tạo được thông báo")
        return 0
