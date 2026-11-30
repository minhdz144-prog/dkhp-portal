"""QUÊN MẬT KHẨU bằng mã 1 lần qua mail (T11.04).

  request_reset  → ghi ĐÚNG 1 bản ghi (queued | decoy | limited), trả mã yêu cầu — phản hồi và số lệnh DB như nhau
  flush          → (Next gọi bằng `after()`, SAU khi đã trả lời) sinh mã, lưu HMAC + hạn TRƯỚC khi gửi, rồi gửi mail
  confirm        → mã 8 số, 10 phút, 5 lần thử, 1 lần dùng → `apply_new_password` (thu hồi mọi phiên)

Máy trạng thái: queued → sending → sent | failed; used; superseded; decoy; limited. `confirm` nhận cả `sending`: máy chủ
chết giữa lúc gửi mail và lúc ghi `sent` thì mã đã mail VẪN dùng được — không cần bước dọn dẹp.

Vì sao KHÔNG reset về mật khẩu mặc định: mật khẩu đó đoán được (mã SV + ngày sinh) → ai bấm "Quên mật khẩu" hộ là chiếm
được tài khoản mà không cần đọc mail. Vì sao KHÔNG gửi mật khẩu qua mail: mật khẩu đổi ngay lúc gửi → người lạ gõ mã SV
là làm nạn nhân văng ra, và mật khẩu nằm mãi trong hộp thư.

Chống dò tài khoản: 2 bước cùng DÃY LỆNH + cùng chữ dù tài khoản có / không / không mail / bị chặn hạn mức. Người lạ yêu
cầu hộ không hủy được mã của nạn nhân (chỉ thay mã khi đưa đúng `previous` của CHÍNH yêu cầu trước, cùng tài khoản).
Mã cũ chỉ bị thay SAU KHI thư mới thật sự đi (ở `flush`): thư mới không đi được thì mã cũ vẫn dùng được.
"""

import asyncio
import hashlib
import hmac
import logging
import secrets
from datetime import datetime, timedelta
from typing import Any, cast

from bson import ObjectId
from pymongo import ReturnDocument
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.database import AsyncDatabase

from app.core.config import effective_mail_provider, settings
from app.core.counters import hit, vn_day
from app.core.db import Doc, with_transaction
from app.core.result import err, ok
from app.core.security import hash_password, hash_token
from app.mail import dispatch
from app.mail.reset_mail import reset_mail
from app.schemas.auth import CurrentUser
from app.services.admin_common import audit
from app.services.auth_service import password_weakness
from app.services.notification_service import notification_doc
from app.services.password_service import OPEN_RESETS, apply_new_password

logger = logging.getLogger("lo_trinh")

CODE_MINUTES = 10
MAX_ATTEMPTS = 5
MAX_WEAK_REFUNDS = 5
PURGE_HOURS = 24
FLUSH_DEADLINE_S = 20
IP_WINDOW_MINUTES = 15

INVALID_CODE = err("Mã chưa đúng hoặc đã hết hạn.", "RESET_INVALID")
DISABLED = err("Tính năng quên mật khẩu đang tắt. Hãy báo người đã cấp tài khoản Ntt.site.", "RESET_DISABLED")
RATE_LIMITED = err("Bạn thao tác quá nhiều lần trong thời gian ngắn. Vui lòng thử lại sau ít phút.", "RATE_LIMITED")

_RESETTABLE_ROLES = ("student", "lecturer")  # PĐT: `testkit set-password --user …`


def _keyed(label: str, message: str) -> str:
    """HMAC-SHA256 (khóa nội bộ + nhãn ngữ cảnh) → lộ DB không dò được; KHÔNG chống lộ biến môi trường máy chủ."""
    key = f"ntt.site/password-reset/{label}/{settings.internal_api_key}".encode()
    return hmac.new(key, message.encode(), hashlib.sha256).hexdigest()


def _code_hash(request_hash: str, code: str) -> str:
    """Băm mã 8 số, gắn với mã yêu cầu (cùng mã ở 2 yêu cầu → 2 băm khác nhau)."""
    return _keyed("code", f"{request_hash}:{code}")


def account_key(username: str) -> str:
    """Băm CÓ KHÓA của mã đăng nhập gõ vào (chuẩn hóa như đăng nhập) — khóa bộ đếm + bản ghi yêu cầu. KHÔNG lưu chữ gõ
    vào: ai gõ nhầm MẬT KHẨU vào ô mã đăng nhập thì mật khẩu sẽ nằm rõ trong DB. Có khóa vì mã SV chỉ 10 chữ số."""
    return _keyed("account", username.strip().lower())


def _window(now: datetime, minutes: int) -> int:
    return int(now.timestamp()) // (minutes * 60)


async def _ip_allowed(db: AsyncDatabase[Doc], kind: str, ip: str, now: datetime, minutes: int, cap: int) -> bool:
    """IP chỉ nằm ở KHÓA bộ đếm, tự xóa sau tối đa 20 phút (không lưu IP ở bản ghi yêu cầu)."""
    key = f"pwreset:{kind}:{ip}:{_window(now, minutes)}"
    return await hit(db, key, cap, now + timedelta(minutes=20))


async def _account_allowed(db: AsyncDatabase[Doc], key: str, now: datetime) -> bool:
    """3 lượt/giờ và 5 lượt/ngày, theo tên gõ vào (đã băm) kể cả không tồn tại.

    Quá giờ thì KHÔNG ăn lượt ngày (bấm nhiều không mất oan) nhưng vẫn chạy đúng số lệnh: đếm vào khóa đệm."""
    day, day_end = vn_day(now)
    base = f"pwreset:acct:{key}"
    hour_ok = await hit(db, f"{base}:h{_window(now, 60)}", settings.reset_account_per_hour, now + timedelta(hours=2))
    if not hour_ok:
        await hit(db, f"{base}:dem", settings.reset_account_per_day, now + timedelta(hours=2))
        return False
    return await hit(db, f"{base}:{day}", settings.reset_account_per_day, day_end + timedelta(hours=1))


async def request_reset(
    db: AsyncDatabase[Doc], username: str, previous: str | None, ip: str, now: datetime
) -> dict[str, Any]:
    if effective_mail_provider(settings) == "off":
        return DISABLED
    if not await _ip_allowed(db, "ip", ip, now, IP_WINDOW_MINUTES, settings.reset_ip_per_15min):
        return RATE_LIMITED
    name = username.strip().lower()
    user = await db["user"].find_one({"username": name}, {"role": 1, "email": 1})
    key = account_key(name)
    allowed = await _account_allowed(db, key, now)
    eligible = (
        user is not None
        and user.get("role") in _RESETTABLE_ROLES
        and dispatch.deliverable(str(user.get("email") or ""), settings)
    )
    status = "decoy" if not eligible else "queued" if allowed else "limited"
    request_id = secrets.token_urlsafe(32)
    await db["password_resets"].insert_one(
        {
            "requestHash": hash_token(request_id),
            "usernameKey": key,
            "userId": user["_id"] if user is not None and status == "queued" else None,
            "status": status,
            # "Gửi lại mã": mã yêu cầu trước — chỉ bị thay khi thư mới ĐÃ đi (xem `flush`)
            "replacesHash": hash_token(previous) if previous and status == "queued" else None,
            "codeHash": None,
            "attempts": 0,
            "weakTries": 0,
            "createdAt": now,
            "expiresAt": None,
            "purgeAt": now + timedelta(hours=PURGE_HOURS),
        }
    )
    return ok({"requestId": request_id})


async def flush(db: AsyncDatabase[Doc], request_id: str, now: datetime) -> None:
    """Gửi mail cho ĐÚNG 1 yêu cầu, sau phản hồi; gọi lại nhiều lần vẫn chỉ 1 thư (queued → sending nguyên tử)."""
    request_hash = hash_token(request_id)
    code = f"{secrets.randbelow(10**8):08d}"
    expires_at = now + timedelta(minutes=CODE_MINUTES)
    # Mã + hạn lưu TRƯỚC khi gửi: thư đã tới tay người nhận thì mã luôn kiểm được
    doc = await db["password_resets"].find_one_and_update(
        {"requestHash": request_hash, "status": "queued"},
        {"$set": {"status": "sending", "codeHash": _code_hash(request_hash, code), "expiresAt": expires_at}},
    )
    if doc is None:
        return
    async with asyncio.timeout(FLUSH_DEADLINE_S):
        # Địa chỉ đọc LÚC GỬI (PĐT có thể vừa đổi)
        user = await db["user"].find_one({"_id": doc["userId"]}, {"email": 1})
        address = str((user or {}).get("email") or "")
        outcome = await dispatch.deliver(db, reset_mail(address, code, expires_at), now, settings)
    await db["password_resets"].update_one(
        {"_id": doc["_id"], "status": "sending"},
        {"$set": {"status": "sent" if outcome == "sent" else "failed"}},
    )
    if outcome == "sent" and doc.get("replacesHash"):
        # Cùng tài khoản + đúng mã yêu cầu trước → mới là "của CHÍNH mình" (người lạ bịa `previous` không đụng được)
        await db["password_resets"].update_one(
            {"requestHash": doc["replacesHash"], "usernameKey": doc["usernameKey"], "status": {"$in": OPEN_RESETS}},
            {"$set": {"status": "superseded"}},
        )


async def confirm(
    db: AsyncDatabase[Doc], request_id: str, code: str, new_password: str, ip: str, now: datetime
) -> dict[str, Any]:
    if not await _ip_allowed(db, "confirm", ip, now, 1, settings.reset_confirm_per_minute):
        return RATE_LIMITED
    request_hash = hash_token(request_id)
    # Luôn tăng lượt TRƯỚC khi so (nguyên tử) + luôn tính HMAC + luôn tra user → không lộ yêu cầu có thật hay không
    doc = await db["password_resets"].find_one_and_update(
        {"requestHash": request_hash}, {"$inc": {"attempts": 1}}, return_document=ReturnDocument.AFTER
    )
    matches = hmac.compare_digest(
        _code_hash(request_hash, code), str((doc or {}).get("codeHash") or _code_hash(request_hash, "không có"))
    )
    user = await db["user"].find_one({"_id": (doc or {}).get("userId") or ObjectId()})
    if (
        doc is None
        or user is None
        or not matches
        or doc["status"] not in ("sending", "sent")
        or doc["attempts"] > MAX_ATTEMPTS
        or doc["expiresAt"] is None
        or doc["expiresAt"] <= now
    ):
        return INVALID_CODE

    weak = password_weakness(user, new_password)
    if weak is not None:
        # Mã ĐÚNG, chỉ mật khẩu chưa đạt → hoàn lượt (tối đa 5 lần) để mã chưa bị tiêu
        await db["password_resets"].update_one(
            {"_id": doc["_id"], "weakTries": {"$lt": MAX_WEAK_REFUNDS}}, {"$inc": {"attempts": -1, "weakTries": 1}}
        )
        return err(weak, "WEAK_PASSWORD")

    password_hash = await hash_password(new_password)  # scrypt TRƯỚC transaction
    actor = cast(
        CurrentUser,
        {"id": str(user["_id"]), "name": user.get("name", ""), "username": user["username"], "role": user["role"]},
    )

    async def tx(s: AsyncClientSession) -> bool:
        won = await db["password_resets"].find_one_and_update(
            {"_id": doc["_id"], "status": {"$in": ["sending", "sent"]}, "codeHash": doc["codeHash"]},
            {"$set": {"status": "used", "usedAt": now}},
            session=s,
        )
        if won is None or await apply_new_password(db, user["_id"], password_hash, now=now, session=s) is None:
            return False
        await db["auditlogs"].insert_one(
            audit(actor, "account.password_reset_self", "Account", user["_id"], {}, now), session=s
        )
        await db["notifications"].insert_one(
            notification_doc(
                user["_id"],
                "account.password_reset",
                "Mật khẩu của bạn vừa được đặt lại bằng mã qua email",
                now,
                body="Mọi thiết bị đã bị đăng xuất. Nếu không phải bạn làm, hãy báo người đã cấp tài khoản Ntt.site.",
                href="/sinh-vien/tai-khoan" if user["role"] == "student" else "/giang-vien/tai-khoan",
            ),
            session=s,
        )
        return True

    return ok({"changed": True}) if await with_transaction(tx) else INVALID_CODE
