"""Đồng ý dùng Trợ lý AI: lưu phiên bản + xác nhận 18+, nhật ký thao tác KHÔNG có nội dung trò chuyện."""

from datetime import UTC, datetime

import pytest
from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase

from app.assistant import consent
from app.core.db import Doc
from app.schemas.auth import CurrentUser

NOW = datetime(2026, 11, 21, 3, 0, tzinfo=UTC)


def student() -> CurrentUser:
    return {"id": str(ObjectId()), "name": "SV thử", "username": "zz-sv", "role": "student"}


async def test_grant_requires_age_confirmation(adb: AsyncDatabase[Doc]) -> None:
    with pytest.raises(ValueError, match="18"):
        await consent.grant(adb, student(), "2026-11-v1", age_confirmed=False, now=NOW)
    assert await adb["assistant_consents"].count_documents({}) == 0


async def test_grant_get_withdraw_with_history(adb: AsyncDatabase[Doc]) -> None:
    actor = student()
    uid = ObjectId(actor["id"])
    assert await consent.get(adb, uid) is None
    await consent.grant(adb, actor, "2026-11-v1", age_confirmed=True, now=NOW)
    got = await consent.get(adb, uid)
    assert got is not None
    assert (got["version"], got["ageConfirmed"], got["grantedAt"]) == ("2026-11-v1", True, NOW)
    # cấp lại (phiên bản mới) → ghi đè, không tạo bản thứ 2
    await consent.grant(adb, actor, "2026-12-v2", age_confirmed=True, now=NOW)
    assert await adb["assistant_consents"].count_documents({"_id": uid}) == 1

    await adb["assistant_conversations"].insert_many([{"userId": uid, "messages": []}, {"userId": ObjectId()}])
    await consent.withdraw(adb, actor, delete_history=True)
    assert await consent.get(adb, uid) is None
    assert await adb["assistant_conversations"].count_documents({"userId": uid}) == 0
    assert await adb["assistant_conversations"].count_documents({}) == 1  # của người khác giữ nguyên

    logs = await adb["auditlogs"].find({"actorId": uid}).sort("createdAt", 1).to_list()
    assert [x["action"] for x in logs] == [
        "assistant.consent.grant",
        "assistant.consent.grant",
        "assistant.consent.withdraw",
    ]
    assert logs[0]["metadata"] == {"version": "2026-11-v1"}
    assert logs[2]["metadata"] == {"deleteHistory": True}
    assert logs[0]["actorRole"] == "student" and logs[0]["targetType"] == "AssistantConsent"


async def test_withdraw_keeping_history(adb: AsyncDatabase[Doc]) -> None:
    actor = student()
    uid = ObjectId(actor["id"])
    await consent.grant(adb, actor, "2026-11-v1", age_confirmed=True, now=NOW)
    await adb["assistant_conversations"].insert_one({"userId": uid, "messages": []})
    await consent.withdraw(adb, actor, delete_history=False)
    assert await consent.get(adb, uid) is None
    assert await adb["assistant_conversations"].count_documents({"userId": uid}) == 1


async def test_is_current(adb: AsyncDatabase[Doc]) -> None:
    actor = student()
    uid = ObjectId(actor["id"])
    assert await consent.is_current(adb, uid, "2026-11-v1") is False
    await consent.grant(adb, actor, "2026-11-v1", age_confirmed=True, now=NOW)
    assert await consent.is_current(adb, uid, "2026-11-v1") is True
    assert await consent.is_current(adb, uid, "2026-12-v2") is False  # đổi nội dung đồng ý → phải đồng ý lại
