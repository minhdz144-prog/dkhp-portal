"""Đăng nhập / phiên / đổi mật khẩu — thay Better Auth (Giai đoạn 6, phase 2).

Giữ dữ liệu cũ: tài khoản ở collection `user` (+ `role`, `username` viết thường), mật khẩu ở `account`
(`providerId: "credential"`, định dạng scrypt của Better Auth — xem `core/security.py`), khóa tạm ở `loginlocks`.
Mới: `auth_sessions` (phiên, token băm SHA-256, TTL), `login_attempts` (rate limit theo IP, TTL 60 giây).

Chống dò mật khẩu 2 lớp (giữ nguyên hành vi cũ):
  1) Rate limit theo IP: tối đa 10 lần thử / 60 giây (mọi lần thử, đúng hay sai).
  2) Khóa tạm theo tài khoản: sai 5 lần trong 15 phút → khóa 15 phút (`domain/lockout.py`).
  3) Mật khẩu BAN ĐẦU (T11.03): sai cộng dồn 10 lần → vô hiệu (bộ đếm không tự đặt lại như khóa tạm).
Thứ tự: rate limit → khóa tạm → giữ lượt mật khẩu ban đầu → kiểm mật khẩu → cập nhật khóa tạm.

Review bảo mật (T6.02) — chống race khi đoán song song:
  - rate limit GHI lượt thử TRƯỚC rồi mới đếm (kể cả chính nó) → một loạt request đồng thời không cùng lọt "< 10";
  - đếm lần sai bằng 1 lệnh cập nhật NGUYÊN TỬ ở DB → N lần đoán song song tăng bộ đếm đủ N (bản đọc-rồi-ghi chỉ +1).
"""

from datetime import datetime, timedelta
from typing import Any, cast

from bson import ObjectId
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.database import AsyncDatabase
from pymongo.errors import DuplicateKeyError

from app.core.config import settings
from app.core.db import Doc, with_transaction
from app.core.result import err, ok
from app.core.security import hash_password, hash_token, new_session_token, verify_password
from app.domain.constants import Role, is_role
from app.domain.initial_password import FLAGGED_SESSION_MINUTES, MAX_INITIAL_FAILURES, parse_dob, weak_reason
from app.domain.lockout import (
    FAILURE_WINDOW_MINUTES,
    LOCK_MINUTES,
    MAX_FAILED,
    LockState,
    check_lock,
    format_retry_after,
)
from app.schemas.auth import CurrentUser
from app.schemas.common import iso_js, to_object_id
from app.services.password_service import (
    apply_new_password,
    refund_initial_attempt,
    reserve_initial_attempt,
    void_initial_password,
)

RATE_LIMIT_WINDOW = timedelta(seconds=60)
RATE_LIMIT_MAX = 10

WRONG_CREDENTIALS = "Mã đăng nhập hoặc mật khẩu chưa đúng. Vui lòng kiểm tra lại."
RATE_LIMITED = "Bạn thử đăng nhập quá nhiều lần trong thời gian ngắn. Vui lòng đợi 1 phút rồi thử lại."


def _to_user(doc: Doc) -> CurrentUser | None:
    role = doc.get("role")
    if not is_role(role):
        return None
    user: CurrentUser = {
        "id": str(doc["_id"]),
        "name": str(doc.get("name", "")),
        "username": str(doc.get("username", "")),
        "role": cast(Role, role),
    }
    if doc.get("mustChangePassword", False):
        user["mustChangePassword"] = True
    return user


async def _credential(db: AsyncDatabase[Doc], user_id: ObjectId) -> Doc | None:
    return await db["account"].find_one({"userId": user_id, "providerId": "credential"})


def _locked_message(retry_after_seconds: int) -> dict[str, Any]:
    return err(
        "Tài khoản tạm khóa do đăng nhập sai nhiều lần. "
        f"Vui lòng thử lại sau {format_retry_after(retry_after_seconds)}.",
        "ACCOUNT_LOCKED",
    )


async def _check_locked(db: AsyncDatabase[Doc], username: str, now: datetime) -> dict[str, Any] | None:
    state = check_lock(cast(LockState | None, await db["loginlocks"].find_one({"username": username})), now)
    return _locked_message(state["retryAfterSeconds"]) if state["locked"] else None


async def register_failure_atomic(db: AsyncDatabase[Doc], username: str, now: datetime) -> None:
    """CÙNG luật với `domain.lockout.register_failure` nhưng chạy NGUYÊN TỬ trong 1 lệnh cập nhật (pipeline).

    Đọc trạng thái → scrypt (~360 ms) → ghi `failedCount = cũ + 1` thì N lần đoán song song chỉ tăng 1 (mất cập nhật);
    ở đây DB tự tính trên giá trị mới nhất của document.
    """
    has_last = {"$ne": [{"$ifNull": ["$lastFailedAt", None]}, None]}
    within_window = {
        "$and": [has_last, {"$lte": [{"$subtract": [now, "$lastFailedAt"]}, FAILURE_WINDOW_MINUTES * 60_000]}]
    }
    lock_expired = {"$and": [{"$ne": [{"$ifNull": ["$lockedUntil", None]}, None]}, {"$lte": ["$lockedUntil", now]}]}
    pipeline: list[Doc] = [
        {
            "$set": {
                "failedCount": {
                    "$cond": [
                        {"$and": [within_window, {"$not": [lock_expired]}]},
                        {"$add": [{"$ifNull": ["$failedCount", 0]}, 1]},
                        1,
                    ]
                },
                "lastFailedAt": now,
            }
        },
        {
            "$set": {
                "lockedUntil": {
                    "$cond": [{"$gte": ["$failedCount", MAX_FAILED]}, now + timedelta(minutes=LOCK_MINUTES), None]
                }
            }
        },
    ]
    try:
        await db["loginlocks"].update_one({"username": username}, pipeline, upsert=True)
    except DuplicateKeyError:
        # 2 lần sai đầu tiên cùng upsert 1 lúc → 1 lần thua unique index → document đã có, cập nhật lại
        await db["loginlocks"].update_one({"username": username}, pipeline)


async def _create_session(
    db: AsyncDatabase[Doc], user_id: ObjectId, now: datetime, user: Doc | None = None
) -> tuple[str, datetime]:
    """Phiên mới. `user` = bản ghi đã đọc TRƯỚC khi so mật khẩu: lấy `passwordVersion` từ đó (không đọc lại) → mật khẩu
    đổi trong lúc đăng nhập đang chạy dở thì phiên này lệch phiên bản, vô dụng. Còn cờ → phiên ≤ 30 phút và ≤ hạn.
    """
    user = user or {}
    token = new_session_token()
    expires_at = now + timedelta(days=settings.session_ttl_days)
    if user.get("mustChangePassword", False):
        expires_at = min(
            now + timedelta(minutes=FLAGGED_SESSION_MINUTES), user.get("initialPasswordExpiresAt") or expires_at
        )
    await db["auth_sessions"].insert_one(
        {
            "tokenHash": hash_token(token),
            "userId": user_id,
            "createdAt": now,
            "expiresAt": expires_at,
            "passwordVersion": user.get("passwordVersion", 0),
        }
    )
    return token, expires_at


async def login(db: AsyncDatabase[Doc], username: str, password: str, ip: str, now: datetime) -> dict[str, Any]:
    name = username.strip().lower()

    # 1) Rate limit theo IP (đếm cả lần đúng — như Better Auth). GHI TRƯỚC rồi đếm (gồm chính lượt này)
    await db["login_attempts"].insert_one({"ip": ip, "at": now})
    recent = await db["login_attempts"].count_documents({"ip": ip, "at": {"$gt": now - RATE_LIMIT_WINDOW}})
    if recent > RATE_LIMIT_MAX:
        return err(RATE_LIMITED, "RATE_LIMITED")

    # 2) Tài khoản đang bị khóa → từ chối ngay, không kiểm mật khẩu
    locked = await _check_locked(db, name, now)
    if locked:
        return locked

    # 3) Kiểm mật khẩu. Tên không tồn tại vẫn chạy ĐỦ các bước (truy vấn account + 1 lần scrypt) → thời gian phản hồi
    #    như nhau, không dò được tài khoản nào tồn tại
    user = await db["user"].find_one({"username": name})
    account = await _credential(db, user["_id"] if user else ObjectId())
    # Mật khẩu ban đầu: GIỮ lượt trước khi so → 20 lượt đoán song song vẫn chỉ so được 10 lần (RT1)
    flagged = bool(user and user.get("mustChangePassword", False))
    reserved = await reserve_initial_attempt(db, user["_id"] if user else None)
    valid = await verify_password(account.get("password") if account else None, password) and user is not None
    if valid and flagged and user is not None:
        # Hết lượt hoặc hết hạn → y hệt "sai mật khẩu" (không mã lỗi riêng: lộ ra là dò được ngày sinh)
        expires = user.get("initialPasswordExpiresAt")
        valid = reserved is not None and (expires is None or expires > now)
    if not valid or user is None:
        await register_failure_atomic(db, name, now)
        exhausted = reserved is not None and reserved["initialPasswordFailures"] >= MAX_INITIAL_FAILURES
        if user is not None and account is not None and exhausted:
            await void_initial_password(db, user["_id"], name, account["password"], now)
        return err(WRONG_CREDENTIALS, "INVALID_CREDENTIALS")
    if reserved is not None:
        await refund_initial_attempt(db, user["_id"])

    await db["loginlocks"].delete_one({"username": name})
    current = _to_user(user)
    if current is None:
        return err("Tài khoản chưa được phân quyền. Vui lòng liên hệ Phòng Đào tạo.", "NO_ROLE")

    token, expires_at = await _create_session(db, user["_id"], now, user)
    return ok({"token": token, "expiresAt": iso_js(expires_at), "user": current})


async def me(db: AsyncDatabase[Doc], token: str | None, now: datetime) -> CurrentUser | None:
    """Người dùng của phiên — LUÔN đọc DB (không cache chéo request): phiên bị thu hồi mất hiệu lực NGAY (R4)."""
    if not token:
        return None
    # 1 lượt DB thay 2 (review T6.04: mỗi trang gọi API 5–8 lần, mỗi lần kiểm phiên) — vẫn đọc DB mỗi request
    pipeline: list[Doc] = [
        {"$match": {"tokenHash": hash_token(token), "expiresAt": {"$gt": now}}},
        {"$limit": 1},
        {
            "$lookup": {
                "from": "user",
                "localField": "userId",
                "foreignField": "_id",
                "pipeline": [
                    {
                        "$project": {
                            "name": 1,
                            "username": 1,
                            "role": 1,
                            "mustChangePassword": 1,
                            "initialPasswordExpiresAt": 1,
                            "passwordVersion": 1,
                        }
                    }
                ],
                "as": "user",
            }
        },
    ]
    rows = await (await db["auth_sessions"].aggregate(pipeline)).to_list()
    # Không có phiên, hoặc tài khoản đã bị xóa (vd. seed lại) → phiên mồ côi không còn hiệu lực
    users = rows[0]["user"] if rows else []
    if not users:
        return None
    user = users[0]
    # Mật khẩu đã đổi từ lúc phiên này sinh ra (kể cả đăng nhập chạy dở) → phiên hết hiệu lực (RT6)
    if rows[0].get("passwordVersion", 0) != user.get("passwordVersion", 0):
        return None
    # Mật khẩu ban đầu hết hạn → phiên của nó cũng hết (không đổi được mật khẩu bằng phiên quá hạn)
    expires = user.get("initialPasswordExpiresAt")
    if user.get("mustChangePassword", False) and expires is not None and expires <= now:
        return None
    return _to_user(user)


async def logout(db: AsyncDatabase[Doc], token: str | None) -> dict[str, Any]:
    if token:
        await db["auth_sessions"].delete_one({"tokenHash": hash_token(token)})
    return ok({"loggedOut": True})


async def revoke_user_sessions(db: AsyncDatabase[Doc], user_id: str) -> int:
    """Đăng xuất MỌI thiết bị của người dùng."""
    oid = to_object_id(user_id)
    if oid is None:
        return 0
    res = await db["auth_sessions"].delete_many({"userId": oid})
    return res.deleted_count


async def change_password(
    db: AsyncDatabase[Doc], user: CurrentUser, current: str, new: str, now: datetime
) -> dict[str, Any]:
    """Đổi mật khẩu → thu hồi MỌI phiên (kể cả phiên đang dùng) và CẤP PHIÊN MỚI cho thiết bị hiện tại.

    Cấp token mới (như Better Auth): cookie phiên cũ nếu đã bị lộ cũng mất hiệu lực sau khi đổi mật khẩu.
    Sai mật khẩu hiện tại được tính vào KHÓA TẠM của tài khoản → người cầm phiên không đoán mật khẩu vô hạn được.
    Ghi bằng compare-and-set trên băm đã kiểm: PĐT đặt lại chen vào giữa thì lần đổi này thua (T11.03).
    """
    oid = to_object_id(user["id"])
    if oid is None:
        return err("Phiên đăng nhập không hợp lệ.", "UNAUTHENTICATED")
    locked = await _check_locked(db, user["username"], now)
    if locked:
        return locked
    account = await _credential(db, oid)
    if account is None or not await verify_password(account.get("password"), current):
        await register_failure_atomic(db, user["username"], now)
        return err("Mật khẩu hiện tại chưa đúng.", "INVALID_PASSWORD")
    doc = await db["user"].find_one({"_id": oid}, {"username": 1, "dateOfBirth": 1}) or {}
    weak = password_weakness(doc, new)
    if weak is not None:
        return err(weak, "WEAK_PASSWORD")
    new_hash = await hash_password(new)  # scrypt TRƯỚC transaction

    async def tx(s: AsyncClientSession) -> Doc | None:
        return await apply_new_password(db, oid, new_hash, now=now, session=s, expected_hash=account["password"])

    updated = await with_transaction(tx)
    if updated is None:
        return err("Mật khẩu vừa được thay đổi ở nơi khác. Vui lòng đăng nhập lại.", "PASSWORD_CHANGED")
    token, expires_at = await _create_session(db, oid, now, updated)
    return ok({"changed": True, "token": token, "expiresAt": iso_js(expires_at)})


def password_weakness(user: Doc, password: str) -> str | None:
    """Lý do mật khẩu mới quá dễ đoán với CHÍNH người này (mã đăng nhập, ngày sinh, tiền tố mật khẩu ban đầu)."""
    return weak_reason(
        password,
        username=str(user.get("username", "")),
        dob=parse_dob(user.get("dateOfBirth")),
        prefix=settings.default_password_prefix,
    )


async def set_password(db: AsyncDatabase[Doc], user_id: str, password: str, now: datetime) -> bool:
    """Đặt thẳng mật khẩu mới (lệnh vận hành) + thu hồi MỌI phiên + gỡ khóa tạm + gỡ cờ bắt đổi."""
    oid = to_object_id(user_id)
    if oid is None:
        return False
    password_hash = await hash_password(password)

    async def tx(s: AsyncClientSession) -> Doc | None:
        return await apply_new_password(db, oid, password_hash, now=now, session=s)

    return await with_transaction(tx) is not None


def credential_doc(user_id: ObjectId, password_hash: str, now: datetime) -> Doc:
    """Bản ghi mật khẩu cho tài khoản mới — cùng cấu trúc Better Auth (`accountId` = id người dùng)."""
    return {
        "accountId": str(user_id),
        "providerId": "credential",
        "userId": user_id,
        "password": password_hash,
        "createdAt": now,
        "updatedAt": now,
    }


async def create_credential(db: AsyncDatabase[Doc], user_id: ObjectId, password: str, now: datetime) -> None:
    await db["account"].insert_one(credential_doc(user_id, await hash_password(password), now))
