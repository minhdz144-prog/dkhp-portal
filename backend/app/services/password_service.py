"""GHI MẬT KHẨU — hàm DUY NHẤT (T11.03, RT5 + RT6).

Trước đây 6 chỗ tự ghi `account.password`, mỗi chỗ nhớ thu hồi phiên / gỡ khóa tạm theo cách riêng; thêm cờ "phải đổi
mật khẩu" + hạn 14 ngày mà 1 chỗ quên là mật khẩu mới vẫn báo hết hạn. Ở đây mọi lần ghi làm ĐỦ, trong 1 transaction:
  1. `account.password` (compare-and-set nếu truyền `expected_hash` — không ghi đè lần đặt lại chen vào giữa);
  2. `user`: cờ, hạn, số lần sai = 0, `passwordVersion` + 1, `activatedAt` nếu vừa gỡ cờ;
  3. thu hồi MỌI phiên · gỡ khóa tạm · hủy mọi mã đặt lại mật khẩu đang mở (T11.04).

`passwordVersion` (thay cho so mốc giờ): phiên ghi lại phiên bản mật khẩu lúc ĐỌC tài khoản; `me()` từ chối phiên khác
phiên bản. Bắt được cả đăng nhập chạy dở — đã so đúng mật khẩu CŨ, phiên ghi vào DB SAU khi mật khẩu đổi — mà không phụ
thuộc đồng hồ (so giờ để lọt khe giữa lúc lấy giờ và lúc commit). pytest quét nguồn: không chỗ nào khác sửa mật khẩu.
"""

import secrets
from datetime import datetime

from bson import ObjectId
from pymongo import ReturnDocument
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.database import AsyncDatabase

from app.core.db import Doc, with_transaction
from app.domain.initial_password import MAX_INITIAL_FAILURES

# Trạng thái mã đặt lại còn có thể dùng (`password_reset_service`)
OPEN_RESETS = ["queued", "sending", "sent"]


def flagged_fields(expires_at: datetime) -> Doc:
    """Trường `user` của tài khoản MỚI đang dùng mật khẩu ban đầu / mật khẩu tạm (phải đổi ở lần đăng nhập đầu)."""
    return {
        "mustChangePassword": True,
        "initialPasswordExpiresAt": expires_at,
        "initialPasswordFailures": 0,
        "passwordVersion": 0,
    }


async def _clear_sessions(db: AsyncDatabase[Doc], user_id: ObjectId, username: str, s: AsyncClientSession) -> None:
    await db["auth_sessions"].delete_many({"userId": user_id}, session=s)
    await db["loginlocks"].delete_many({"username": username}, session=s)


async def cancel_open_resets(db: AsyncDatabase[Doc], user_id: ObjectId, s: AsyncClientSession) -> None:
    """Mật khẩu hoặc email vừa đổi bằng đường khác → mã đã gửi (có thể nằm ở hộp thư cũ) hết dùng được."""
    await db["password_resets"].update_many(
        {"userId": user_id, "status": {"$in": OPEN_RESETS}}, {"$set": {"status": "superseded"}}, session=s
    )


async def apply_new_password(
    db: AsyncDatabase[Doc],
    user_id: ObjectId,
    password_hash: str,
    *,
    now: datetime,
    session: AsyncClientSession,
    expected_hash: str | None = None,
    must_change_until: datetime | None = None,
) -> Doc | None:
    """Ghi mật khẩu (đã băm — scrypt phải chạy TRƯỚC transaction). Trả `user` sau khi ghi.

    `None` = không có bản ghi mật khẩu, hoặc mật khẩu đã bị đổi từ lúc đọc (`expected_hash` lệch) — không ghi gì.
    `must_change_until`: mật khẩu tạm → bật cờ bắt đổi + hạn; bỏ trống = mật khẩu do chính chủ đặt → gỡ cờ.
    """
    match: Doc = {"userId": user_id, "providerId": "credential"}
    if expected_hash is not None:
        match["password"] = expected_hash
    res = await db["account"].update_one(
        match, {"$set": {"password": password_hash, "updatedAt": now}}, session=session
    )
    if res.matched_count == 0:
        return None
    must_change = must_change_until is not None
    user = await db["user"].find_one_and_update(
        {"_id": user_id},
        [
            {
                "$set": {
                    "activatedAt": "$$REMOVE"
                    if must_change
                    else {
                        "$cond": [
                            {"$eq": ["$mustChangePassword", True]},
                            now,
                            {"$ifNull": ["$activatedAt", "$$REMOVE"]},
                        ]
                    },
                    "mustChangePassword": must_change,
                    "initialPasswordExpiresAt": must_change_until,
                    "initialPasswordFailures": 0,
                    "initialPasswordVoided": "$$REMOVE",
                    "passwordVersion": {"$add": [{"$ifNull": ["$passwordVersion", 0]}, 1]},
                    "updatedAt": now,
                }
            }
        ],
        return_document=ReturnDocument.AFTER,
        session=session,
    )
    username = str((user or {}).get("username", ""))
    await _clear_sessions(db, user_id, username, session)
    await cancel_open_resets(db, user_id, session)
    return user


# ---------------------------------------------------------------- giới hạn sai cộng dồn của mật khẩu ban đầu


async def reserve_initial_attempt(db: AsyncDatabase[Doc], user_id: ObjectId | None) -> Doc | None:
    """GIỮ 1 lượt thử mật khẩu ban đầu TRƯỚC khi so (nguyên tử) → N lượt đoán song song không lọt quá 10 lần so.

    `None` = tài khoản không dùng mật khẩu ban đầu, không tồn tại, hoặc đã hết lượt. Luôn tốn đúng 1 lệnh DB (tài khoản
    không tồn tại → `_id` giả) để không dò được loại tài khoản.
    """
    return await db["user"].find_one_and_update(
        {
            "_id": user_id if user_id is not None else ObjectId(),
            "mustChangePassword": True,
            "initialPasswordFailures": {"$lt": MAX_INITIAL_FAILURES},
        },
        {"$inc": {"initialPasswordFailures": 1}},
        projection={"initialPasswordFailures": 1},
        return_document=ReturnDocument.AFTER,
    )


async def refund_initial_attempt(db: AsyncDatabase[Doc], user_id: ObjectId) -> None:
    """Đăng nhập ĐÚNG → trả lượt đã giữ (chỉ lần SAI mới cộng dồn). Đã vô hiệu thì KHÔNG hoàn: lượt đúng chạy dở hoàn
    muộn sẽ kéo bộ đếm về 9 → PĐT thấy "chưa kích hoạt" dù mật khẩu đã bị thay."""
    await db["user"].update_one(
        {
            "_id": user_id,
            "mustChangePassword": True,
            "initialPasswordFailures": {"$gt": 0},
            "initialPasswordVoided": {"$ne": True},
        },
        {"$inc": {"initialPasswordFailures": -1}},
    )


async def void_initial_password(
    db: AsyncDatabase[Doc], user_id: ObjectId, username: str, guessed_hash: str, now: datetime
) -> None:
    """Sai đủ 10 lần → thay băm bằng chuỗi ngẫu nhiên không ai biết + nhật ký hệ thống. PĐT đặt lại mới vào được.

    - Compare-and-set trên CHÍNH băm vừa bị đoán (review M1): PĐT đặt lại / chủ tài khoản đổi mật khẩu chen vào giữa thì
      không được đè lên mật khẩu MỚI, cũng không ghi nhật ký sai. Cả 3 lệnh trong 1 transaction: `apply_new_password`
      cũng ghi 2 document này trong transaction → MongoDB xếp thứ tự, không có "mật khẩu mới + trạng thái hết lượt".
    - Băm giả đúng định dạng nhưng KHÔNG chạy scrypt (~360 ms): lượt thứ 10 không chậm hơn các lượt khác.
    - Nhật ký có mã đăng nhập (như `admin.create`) → PĐT biết ngay tài khoản nào bị dò.
    """
    unusable = f"{secrets.token_hex(16)}:{secrets.token_hex(64)}"

    async def tx(s: AsyncClientSession) -> None:
        res = await db["account"].update_one(
            {"userId": user_id, "providerId": "credential", "password": guessed_hash},
            {"$set": {"password": unusable, "updatedAt": now}},
            session=s,
        )
        if res.matched_count == 0:
            return
        await db["user"].update_one(
            {"_id": user_id, "mustChangePassword": True},
            {"$set": {"initialPasswordFailures": MAX_INITIAL_FAILURES, "initialPasswordVoided": True}},
            session=s,
        )
        await db["auditlogs"].insert_one(
            {
                "actorId": user_id,
                "actorRole": "system",
                "action": "account.initial_password_voided",
                "targetType": "Account",
                "targetId": user_id,
                "metadata": {"code": username},
                "createdAt": now,
            },
            session=s,
        )

    await with_transaction(tx)
