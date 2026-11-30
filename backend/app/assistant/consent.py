"""Đồng ý dùng Trợ lý AI — RIÊNG với đồng ý cookie (Gđ 9): dữ liệu đi ra NGOÀI (Google Gemini API, gói miễn phí).

`assistant_consents`: `_id = userId`, `version` (đổi nội dung khối đồng ý → tăng `AI_CONSENT_VERSION` → đồng ý lại),
`ageConfirmed` (điều khoản Gemini API: người dùng từ 18 tuổi — SV tự xác nhận), `grantedAt`. Giữ tới khi SV rút lại.
Nhật ký thao tác ghi lần đồng ý / rút đồng ý — KHÔNG có nội dung trò chuyện.
"""

from datetime import datetime

from bson import ObjectId
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.database import AsyncDatabase

from app.core.db import Doc, with_transaction
from app.schemas.auth import CurrentUser
from app.services.admin_common import audit


async def get(db: AsyncDatabase[Doc], user_id: ObjectId) -> Doc | None:
    return await db["assistant_consents"].find_one({"_id": user_id})


async def is_current(db: AsyncDatabase[Doc], user_id: ObjectId, version: str) -> bool:
    doc = await get(db, user_id)
    return doc is not None and doc.get("version") == version and doc.get("ageConfirmed") is True


async def grant(
    db: AsyncDatabase[Doc], actor: CurrentUser, version: str, *, age_confirmed: bool, now: datetime
) -> None:
    if age_confirmed is not True:
        raise ValueError("Cần xác nhận từ 18 tuổi trở lên.")
    uid = ObjectId(actor["id"])

    async def tx(s: AsyncClientSession) -> None:
        await db["assistant_consents"].update_one(
            {"_id": uid},
            {"$set": {"version": version, "ageConfirmed": True, "grantedAt": now}},
            upsert=True,
            session=s,
        )
        await db["auditlogs"].insert_one(
            audit(actor, "assistant.consent.grant", "AssistantConsent", uid, {"version": version}), session=s
        )

    await with_transaction(tx)


async def withdraw(db: AsyncDatabase[Doc], actor: CurrentUser, *, delete_history: bool) -> None:
    uid = ObjectId(actor["id"])

    async def tx(s: AsyncClientSession) -> None:
        await db["assistant_consents"].delete_one({"_id": uid}, session=s)
        if delete_history:
            await db["assistant_conversations"].delete_many({"userId": uid}, session=s)
        await db["auditlogs"].insert_one(
            audit(actor, "assistant.consent.withdraw", "AssistantConsent", uid, {"deleteHistory": delete_history}),
            session=s,
        )

    await with_transaction(tx)
