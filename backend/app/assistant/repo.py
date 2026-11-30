"""Lưu hội thoại — `assistant_conversations`. MỌI hàm lọc theo `userId` của PHIÊN (không bao giờ chỉ theo id hội thoại).

1 document / cuộc trò chuyện (≤ 40 tin × ~2 KB ≪ 16 MB), cả cuộc hết hạn cùng lúc: `expiresAt = lần hỏi cuối + 180 ngày`
(TTL). `clientIds` = mảng clientId của các câu hỏi (index thường `(userId, clientIds)`) → gửi lại cùng clientId
(mạng chập chờn, bấm 2 lần) được phát lại câu trả lời cũ thay vì gọi model lần nữa.

Tin: `{id, role: user|assistant, text, at}`; người hỏi thêm `clientId`, `masked`; trợ lý thêm
`status: streaming|done|error|stopped`, `startedAt`, `cards`, `sources`, `grounded`, `errorCode?`,
`rating?{value, reason}`.
`MemoryRepo` cùng giao diện, cho bộ đánh giá P6 (không ghi hội thoại thật vào DB).
"""

import secrets
from copy import deepcopy
from datetime import datetime, timedelta
from typing import Any, Protocol

from bson import ObjectId
from pymongo import DESCENDING
from pymongo.asynchronous.database import AsyncDatabase

from app.core.db import Doc

MAX_LIST = 20


def new_message_id() -> str:
    return f"m-{secrets.token_hex(6)}"


class ConversationRepo(Protocol):
    async def create(self, user_id: ObjectId, title: str, now: datetime, retention_days: int) -> str: ...
    async def get_owned(self, user_id: ObjectId, conv_id: str) -> Doc | None: ...
    async def find_by_client_id(self, user_id: ObjectId, client_id: str) -> Doc | None: ...
    async def start_turn(
        self, user_id: ObjectId, conv_id: str, user_msg: Doc, assistant_msg: Doc, now: datetime, retention_days: int
    ) -> None: ...
    async def finish_message(self, user_id: ObjectId, conv_id: str, message_id: str, fields: Doc) -> None: ...
    async def list_owned(self, user_id: ObjectId) -> list[Doc]: ...
    async def delete_owned(self, user_id: ObjectId, conv_id: str) -> bool: ...
    async def delete_all(self, user_id: ObjectId) -> int: ...
    async def set_rating(self, user_id: ObjectId, message_id: str, rating: Doc | None) -> bool: ...


def _oid(value: str) -> ObjectId | None:
    return ObjectId(value) if ObjectId.is_valid(value) and len(value) == 24 else None


class DbRepo:
    def __init__(self, db: AsyncDatabase[Doc]) -> None:
        self.col = db["assistant_conversations"]

    async def create(self, user_id: ObjectId, title: str, now: datetime, retention_days: int) -> str:
        # expiresAt NGAY khi tạo (review M2): Dừng/đóng tab giữa lúc tạo và lúc lưu câu hỏi → cuộc rỗng vẫn tự hết hạn
        doc = {
            "userId": user_id,
            "title": title,
            "createdAt": now,
            "updatedAt": now,
            "expiresAt": now + timedelta(days=retention_days),
            "clientIds": [],
            "messages": [],
        }
        return str((await self.col.insert_one(doc)).inserted_id)

    async def get_owned(self, user_id: ObjectId, conv_id: str) -> Doc | None:
        oid = _oid(conv_id)
        return None if oid is None else await self.col.find_one({"_id": oid, "userId": user_id})

    async def find_by_client_id(self, user_id: ObjectId, client_id: str) -> Doc | None:
        return await self.col.find_one({"userId": user_id, "clientIds": client_id})

    async def start_turn(
        self, user_id: ObjectId, conv_id: str, user_msg: Doc, assistant_msg: Doc, now: datetime, retention_days: int
    ) -> None:
        await self.col.update_one(
            {"_id": ObjectId(conv_id), "userId": user_id},
            {
                "$push": {"messages": {"$each": [user_msg, assistant_msg]}},
                "$addToSet": {"clientIds": user_msg["clientId"]},
                "$set": {"updatedAt": now, "expiresAt": now + timedelta(days=retention_days)},
            },
        )

    async def finish_message(self, user_id: ObjectId, conv_id: str, message_id: str, fields: Doc) -> None:
        await self.col.update_one(
            {"_id": ObjectId(conv_id), "userId": user_id, "messages.id": message_id},
            {"$set": {f"messages.$.{k}": v for k, v in fields.items()}},
        )

    async def list_owned(self, user_id: ObjectId) -> list[Doc]:
        pipeline: list[Doc] = [
            {"$match": {"userId": user_id, "messages.0": {"$exists": True}}},
            {"$sort": {"updatedAt": DESCENDING, "_id": DESCENDING}},
            {"$limit": MAX_LIST},
            # turns = số câu hỏi (tin của người hỏi)
            {
                "$project": {
                    "title": 1,
                    "updatedAt": 1,
                    "turns": {
                        "$size": {
                            "$filter": {
                                "input": {"$ifNull": ["$messages", []]},
                                "cond": {"$eq": ["$$this.role", "user"]},
                            }
                        }
                    },
                }
            },
        ]
        cursor = await self.col.aggregate(pipeline)
        return await cursor.to_list()

    async def export_owned(self, user_id: ObjectId, now: datetime, limit: int) -> list[Doc]:
        """Cuộc CÒN HẠN kèm tin nhắn (T11.02 — tải dữ liệu của tôi), mới nhất trước. TTL monitor xóa trễ ~60 s nên phải
        tự lọc `expiresAt`. Không trả `_id`/`userId`/`clientIds`."""
        cursor = await self.col.aggregate(
            [
                {"$match": {"userId": user_id, "messages.0": {"$exists": True}, "expiresAt": {"$gt": now}}},
                {"$sort": {"updatedAt": DESCENDING, "_id": DESCENDING}},
                {"$limit": limit},
                {"$project": {"_id": 0, "title": 1, "createdAt": 1, "updatedAt": 1, "expiresAt": 1, "messages": 1}},
            ]
        )
        return await cursor.to_list()

    async def delete_owned(self, user_id: ObjectId, conv_id: str) -> bool:
        oid = _oid(conv_id)
        return oid is not None and (await self.col.delete_one({"_id": oid, "userId": user_id})).deleted_count == 1

    async def delete_all(self, user_id: ObjectId) -> int:
        return (await self.col.delete_many({"userId": user_id})).deleted_count

    async def set_rating(self, user_id: ObjectId, message_id: str, rating: Doc | None) -> bool:
        res = await self.col.update_one(
            {"userId": user_id, "messages": {"$elemMatch": {"id": message_id, "role": "assistant"}}},
            {"$set": {"messages.$.rating": rating}},
        )
        return res.matched_count == 1


class MemoryRepo:
    """Cùng giao diện `DbRepo`, giữ trong bộ nhớ (bộ đánh giá: không ghi hội thoại thật)."""

    def __init__(self) -> None:
        self.docs: dict[str, Doc] = {}

    async def create(self, user_id: ObjectId, title: str, now: datetime, retention_days: int) -> str:
        cid = str(ObjectId())
        self.docs[cid] = {
            "_id": ObjectId(cid),
            "userId": user_id,
            "title": title,
            "createdAt": now,
            "updatedAt": now,
            "expiresAt": now + timedelta(days=retention_days),
            "clientIds": [],
            "messages": [],
        }
        return cid

    async def get_owned(self, user_id: ObjectId, conv_id: str) -> Doc | None:
        doc = self.docs.get(conv_id)
        return deepcopy(doc) if doc is not None and doc["userId"] == user_id else None

    async def find_by_client_id(self, user_id: ObjectId, client_id: str) -> Doc | None:
        for doc in self.docs.values():
            if doc["userId"] == user_id and client_id in doc["clientIds"]:
                return deepcopy(doc)
        return None

    async def start_turn(
        self, user_id: ObjectId, conv_id: str, user_msg: Doc, assistant_msg: Doc, now: datetime, retention_days: int
    ) -> None:
        doc = self.docs[conv_id]
        assert doc["userId"] == user_id
        doc["messages"].extend([deepcopy(user_msg), deepcopy(assistant_msg)])
        doc["clientIds"].append(user_msg["clientId"])
        doc["updatedAt"], doc["expiresAt"] = now, now + timedelta(days=retention_days)

    async def finish_message(self, user_id: ObjectId, conv_id: str, message_id: str, fields: Doc) -> None:
        doc = self.docs[conv_id]
        assert doc["userId"] == user_id
        for m in doc["messages"]:
            if m["id"] == message_id:
                m.update(deepcopy(fields))

    async def list_owned(self, user_id: ObjectId) -> list[Doc]:
        own = [d for d in self.docs.values() if d["userId"] == user_id and d["messages"]]
        own.sort(key=lambda d: d["updatedAt"], reverse=True)
        return [
            {
                "_id": d["_id"],
                "title": d["title"],
                "updatedAt": d["updatedAt"],
                "turns": sum(m["role"] == "user" for m in d["messages"]),
            }
            for d in own
        ]

    async def delete_owned(self, user_id: ObjectId, conv_id: str) -> bool:
        doc = self.docs.get(conv_id)
        if doc is None or doc["userId"] != user_id:
            return False
        del self.docs[conv_id]
        return True

    async def delete_all(self, user_id: ObjectId) -> int:
        ids = [k for k, d in self.docs.items() if d["userId"] == user_id]
        for k in ids:
            del self.docs[k]
        return len(ids)

    async def set_rating(self, user_id: ObjectId, message_id: str, rating: Doc | None) -> bool:
        for d in self.docs.values():
            if d["userId"] != user_id:
                continue
            for m in d["messages"]:
                if m["id"] == message_id and m["role"] == "assistant":
                    m["rating"] = rating
                    return True
        return False


def view_message(m: Doc, now: datetime, lock_ttl_s: int) -> dict[str, Any]:
    """Tin → JSON cho giao diện. Tin `streaming` quá hạn khóa = lượt đã chết (máy chủ tắt giữa chừng) → `error`."""
    out: dict[str, Any] = {"id": m["id"], "role": m["role"], "text": m.get("text", "")}
    if m["role"] == "user":
        out["masked"] = bool(m.get("masked"))
        return out
    status = m.get("status", "done")
    if status == "streaming" and m.get("startedAt") and m["startedAt"] < now - timedelta(seconds=lock_ttl_s):
        out.update({"status": "error", "errorCode": "AI_INTERRUPTED"})
    else:
        out["status"] = status
        if m.get("errorCode"):
            out["errorCode"] = m["errorCode"]
    out.update(
        {
            "cards": m.get("cards", []),
            "sources": m.get("sources", []),
            "grounded": m.get("grounded", True),
            "rating": m.get("rating"),
        }
    )
    return out
