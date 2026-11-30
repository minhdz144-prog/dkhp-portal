"""QUẢN LÝ NGƯỜI DÙNG (PĐT) — bản Python của `user-admin.service.ts`. T6.04 gói D: phần ĐỌC; T6.05 gói C: tạo/sửa/
đặt lại mật khẩu (tài khoản + hồ sơ + nhật ký trong 1 transaction). T11.03: mật khẩu ban đầu theo ngày sinh, cờ bắt
đổi lần đầu, hộp "Email & ngày sinh".
"""

import asyncio
import logging
import secrets
from collections.abc import Callable
from datetime import datetime, timedelta
from typing import Any, Literal

from bson import ObjectId
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.database import AsyncDatabase
from pymongo.errors import PyMongoError

from app.core.config import settings
from app.core.db import Doc, with_transaction
from app.core.result import err, ok
from app.core.security import hash_password
from app.domain.initial_password import (
    INITIAL_PASSWORD_DAYS,
    MAX_INITIAL_FAILURES,
    account_state,
    initial_password,
    parse_dob,
)
from app.domain.js import js_trim
from app.schemas.admin import (
    ContactInput,
    LecturerCreateInput,
    LecturerUpdateInput,
    StudentCreateInput,
    StudentUpdateInput,
)
from app.schemas.auth import CurrentUser
from app.schemas.common import iso_js, paginated, regex_ci, to_object_id
from app.services.admin_common import audit, duplicate_field, is_duplicate_key, timestamp
from app.services.auth_service import credential_doc
from app.services.notification_service import notification_doc, notify
from app.services.password_service import apply_new_password, cancel_open_resets, flagged_fields

logger = logging.getLogger("lo_trinh")


async def list_students(db: AsyncDatabase[Doc], q: str, page: int, page_size: int) -> dict[str, Any]:
    flt: Doc = (
        {"$or": [{"studentCode": regex_ci(q)}, {"fullName": regex_ci(q)}, {"className": regex_ci(q)}]} if q else {}
    )
    total, docs = await asyncio.gather(
        db["students"].count_documents(flt),
        db["students"].find(flt).sort("studentCode", 1).skip((page - 1) * page_size).limit(page_size).to_list(),
    )
    majors = await db["majors"].find({"_id": {"$in": [d["majorId"] for d in docs]}}, {"name": 1}).to_list()
    major_by = {str(m["_id"]): m["name"] for m in majors}
    items = [
        {
            "id": str(s["_id"]),
            "userId": str(s["userId"]),
            "code": s["studentCode"],
            "fullName": s["fullName"],
            "majorName": major_by.get(str(s["majorId"]), ""),
            "cohort": s["cohort"],
            "className": s.get("className") or "",
            "status": s.get("status") or "dang-hoc",
        }
        for s in docs
    ]
    return paginated(items, total, page, page_size)


async def list_lecturers(db: AsyncDatabase[Doc], q: str, page: int, page_size: int) -> dict[str, Any]:
    flt: Doc = {"$or": [{"lecturerCode": regex_ci(q)}, {"fullName": regex_ci(q)}]} if q else {}
    total, docs = await asyncio.gather(
        db["lecturers"].count_documents(flt),
        db["lecturers"].find(flt).sort("lecturerCode", 1).skip((page - 1) * page_size).limit(page_size).to_list(),
    )
    faculties = await db["faculties"].find({"_id": {"$in": [d["facultyId"] for d in docs]}}, {"name": 1}).to_list()
    faculty_by = {str(f["_id"]): f["name"] for f in faculties}
    items = [
        {
            "id": str(lec["_id"]),
            "userId": str(lec["userId"]),
            "code": lec["lecturerCode"],
            "fullName": lec["fullName"],
            "facultyId": str(lec["facultyId"]),
            "facultyName": faculty_by.get(str(lec["facultyId"]), ""),
            "academicTitle": lec.get("academicTitle") or "",
        }
        for lec in docs
    ]
    return paginated(items, total, page, page_size)


async def list_major_and_faculty_options(db: AsyncDatabase[Doc]) -> dict[str, Any]:
    majors, faculties = await asyncio.gather(
        db["majors"].find({}, {"code": 1, "name": 1}).sort("name", 1).to_list(),
        db["faculties"].find({}, {"name": 1}).sort("name", 1).to_list(),
    )
    return {
        "majors": [{"id": str(m["_id"]), "label": f"{m['name']} ({m['code']})"} for m in majors],
        "faculties": [{"id": str(f["_id"]), "label": f["name"]} for f in faculties],
    }


# ---------------------------------------------------------------- T6.05 gói C: GHI
#
# - Tạo tài khoản SV: có tiền tố cấu hình + ngày sinh → mật khẩu BAN ĐẦU theo mẫu; không thì NGẪU NHIÊN. GV và "Đặt lại
#   mật khẩu": luôn ngẫu nhiên. Mọi mật khẩu PĐT cấp: hiện 1 lần, bắt đổi ở lần đăng nhập đầu, hạn 14 ngày (T11.03).
# - Bản TS: tài khoản (Better Auth) và hồ sơ (Student/Lecturer) ở 2 nơi → tạo hồ sơ lỗi thì XÓA BÙ tài khoản.
#   Bản Python sở hữu cả 3 collection → `user` + `account` + hồ sơ + AuditLog trong 1 TRANSACTION (lỗi = không còn gì).
#   Băm scrypt (~0,3 s, chạy ở thread riêng) làm TRƯỚC transaction → transaction ngắn, chạy lại không băm lại.
# - Không xóa người dùng (còn điểm, đăng ký, nhật ký) — đổi tình trạng "Thôi học" thay cho xóa.

EMAIL_DOMAIN = "lotrinh.local"
_TEMP_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789"


def generate_temp_password() -> str:
    """12 ký tự ngẫu nhiên (bỏ ký tự dễ nhầm 0/O, 1/l/I) dạng "Lt@abcde-fghij" — giống bản TS."""
    body = "".join(_TEMP_ALPHABET[b % len(_TEMP_ALPHABET)] for b in secrets.token_bytes(10))
    return f"Lt@{body[:5]}-{body[5:]}"


def internal_email(username: str) -> str:
    """Địa chỉ nội bộ của tài khoản chưa có email trường cấp (`.local` — không gửi mail tới được)."""
    return f"{js_trim(username)}@{EMAIL_DOMAIN}".lower()


EMAIL_DOMAIN_MESSAGE = "Email phải thuộc tên miền trường cấp đã cấu hình."
EMAIL_TAKEN_MESSAGE = "Email này đang được một tài khoản khác dùng."


def edu_email_error(email: str) -> dict[str, Any] | None:
    """Email trường cấp phải đúng tên miền cấu hình (`.local` và miền lạ đều bị chặn — không gửi nhầm người thật)."""
    if email and email.rpartition("@")[2] not in settings.email_domains:
        return err(EMAIL_DOMAIN_MESSAGE, "EMAIL_DOMAIN")
    return None


def account_policy() -> dict[str, Any]:
    """Quy tắc tài khoản cho giao diện PĐT (T11.03) — KHÔNG trả tiền tố."""
    return {
        "initialPasswordByBirthDate": bool(settings.default_password_prefix),
        "emailDomains": sorted(settings.email_domains),
        "expiresInDays": INITIAL_PASSWORD_DAYS,
        "maxFailures": MAX_INITIAL_FAILURES,
    }


def _user_doc(username: str, name: str, role: str, ts: datetime, email: str = "", **extra: Any) -> Doc:
    """Cùng cấu trúc `createUser` của Better Auth (tên đăng nhập viết thường, `displayUsername` giữ nguyên)."""
    return {
        "name": name,
        "email": email or internal_email(username),
        "emailVerified": True,
        "username": js_trim(username).lower(),
        "displayUsername": js_trim(username),
        "role": role,
        "createdAt": ts,
        "updatedAt": ts,
        **extra,
    }


async def _create_account(
    db: AsyncDatabase[Doc],
    actor: CurrentUser,
    role: str,
    username: str,
    full_name: str,
    collection: str,
    profile: Doc,
    target_type: str,
    now: datetime,
    *,
    password: str | None = None,
    email: str = "",
    dob: str | None = None,
) -> Doc | str:
    """Trả `{id, username, tempPassword, expiresAt}` hoặc mã lỗi trùng ("DUPLICATE" | "EMAIL_TAKEN")."""
    temp_password = password or generate_temp_password()
    password_hash = await hash_password(temp_password)
    expires_at = now + timedelta(days=INITIAL_PASSWORD_DAYS)
    extra = flagged_fields(expires_at) | ({"dateOfBirth": dob} if dob else {})

    async def tx(s: AsyncClientSession) -> str:
        ts = timestamp()
        user = _user_doc(username, full_name, role, ts, email, **extra)
        user_id = (await db["user"].insert_one(user, session=s)).inserted_id
        await db["account"].insert_one(credential_doc(user_id, password_hash, ts), session=s)
        doc = {"userId": user_id, **profile, "createdAt": ts, "updatedAt": ts}
        profile_id = (await db[collection].insert_one(doc, session=s)).inserted_id
        await db["auditlogs"].insert_one(
            audit(actor, "admin.create", target_type, profile_id, {"code": username}, ts), session=s
        )
        return str(profile_id)

    try:
        profile_id = await with_transaction(tx)
    except PyMongoError as e:
        if is_duplicate_key(e):
            return "EMAIL_TAKEN" if duplicate_field(e) == "email" else "DUPLICATE"
        raise
    return {
        "id": profile_id,
        "username": username,
        "tempPassword": temp_password,
        "expiresAt": iso_js(expires_at),
    }


async def create_student(db: AsyncDatabase[Doc], data: StudentCreateInput, actor: CurrentUser, now: datetime) -> Doc:
    bad_email = edu_email_error(data.email)
    if bad_email:
        return bad_email
    if await db["students"].find_one({"studentCode": data.studentCode}, {"_id": 1}):
        return err(f"Mã sinh viên {data.studentCode} đã tồn tại.", "DUPLICATE")
    if not await db["majors"].find_one({"_id": ObjectId(data.majorId)}, {"_id": 1}):
        return err("Ngành không tồn tại.", "INVALID_REFERENCE")
    profile = {
        "studentCode": data.studentCode,
        "fullName": data.fullName,
        "majorId": ObjectId(data.majorId),
        "cohort": data.cohort,
        "className": data.className,
        "status": "dang-hoc",
        "enrollmentRevision": 0,
    }
    dob = parse_dob(data.dateOfBirth)
    prefix = settings.default_password_prefix
    try:
        out = await _create_account(
            db,
            actor,
            "student",
            data.studentCode,
            data.fullName,
            "students",
            profile,
            "Student",
            now,
            password=initial_password(prefix, dob) if prefix and dob else None,
            email=data.email,
            dob=data.dateOfBirth,
        )
    except PyMongoError:
        logger.exception("[create_student]")
        return err("Không tạo được tài khoản sinh viên. Vui lòng thử lại.")
    if out == "EMAIL_TAKEN":
        return err(EMAIL_TAKEN_MESSAGE, "EMAIL_TAKEN")
    if out == "DUPLICATE":
        return err(f"Tài khoản {data.studentCode} đã tồn tại.", "DUPLICATE")
    return ok(out)


async def create_lecturer(db: AsyncDatabase[Doc], data: LecturerCreateInput, actor: CurrentUser, now: datetime) -> Doc:
    if await db["lecturers"].find_one({"lecturerCode": data.lecturerCode}, {"_id": 1}):
        return err(f"Mã giảng viên {data.lecturerCode} đã tồn tại.", "DUPLICATE")
    if not await db["faculties"].find_one({"_id": ObjectId(data.facultyId)}, {"_id": 1}):
        return err("Khoa không tồn tại.", "INVALID_REFERENCE")
    profile = {
        "lecturerCode": data.lecturerCode,
        "fullName": data.fullName,
        "facultyId": ObjectId(data.facultyId),
        "academicTitle": data.academicTitle,
    }
    try:
        out = await _create_account(
            db, actor, "lecturer", data.lecturerCode, data.fullName, "lecturers", profile, "Lecturer", now
        )
    except PyMongoError:
        logger.exception("[create_lecturer]")
        return err("Không tạo được tài khoản giảng viên. Vui lòng thử lại.")
    if out == "DUPLICATE":
        return err(f"Tài khoản {data.lecturerCode} đã tồn tại.", "DUPLICATE")
    return ok(out)


async def _update_profile(
    db: AsyncDatabase[Doc],
    collection: str,
    profile_id: ObjectId,
    update: Doc,
    actor: CurrentUser,
    target_type: str,
    meta_of: Callable[[Doc], Doc],
) -> bool:
    """Sửa hồ sơ + đồng bộ tên hiển thị của tài khoản + AuditLog trong 1 transaction."""

    async def tx(s: AsyncClientSession) -> bool:
        ts = timestamp()
        before = await db[collection].find_one_and_update(
            {"_id": profile_id}, {"$set": {**update, "updatedAt": ts}}, session=s
        )
        if before is None:
            return False
        if before.get("fullName") != update["fullName"]:
            await db["user"].update_one(
                {"_id": before["userId"]}, {"$set": {"name": update["fullName"], "updatedAt": ts}}, session=s
            )
        await db["auditlogs"].insert_one(
            audit(actor, "admin.update", target_type, profile_id, meta_of(before), ts), session=s
        )
        return True

    return await with_transaction(tx)


async def update_student(db: AsyncDatabase[Doc], student_id: str, data: StudentUpdateInput, actor: CurrentUser) -> Doc:
    """Tình trạng ≠ "Đang học" → luật 1 chặn đăng ký học phần."""
    oid = to_object_id(student_id)
    if oid is None:
        return err("Sinh viên không tồn tại.", "NOT_FOUND")
    update = data.model_dump()

    def meta(before: Doc) -> Doc:
        return {"code": before["studentCode"], "statusBefore": before.get("status"), "statusAfter": data.status}

    try:
        updated = await _update_profile(db, "students", oid, update, actor, "Student", meta)
    except PyMongoError:
        logger.exception("[update_student]")
        return err("Không lưu được sinh viên. Vui lòng thử lại.")
    return ok({"id": str(oid)}) if updated else err("Sinh viên không tồn tại.", "NOT_FOUND")


async def update_lecturer(
    db: AsyncDatabase[Doc], lecturer_id: str, data: LecturerUpdateInput, actor: CurrentUser
) -> Doc:
    oid = to_object_id(lecturer_id)
    if oid is None:
        return err("Giảng viên không tồn tại.", "NOT_FOUND")
    if not await db["faculties"].find_one({"_id": ObjectId(data.facultyId)}, {"_id": 1}):
        return err("Khoa không tồn tại.", "INVALID_REFERENCE")
    update = {**data.model_dump(), "facultyId": ObjectId(data.facultyId)}
    try:
        updated = await _update_profile(
            db, "lecturers", oid, update, actor, "Lecturer", lambda before: {"code": before["lecturerCode"]}
        )
    except PyMongoError:
        logger.exception("[update_lecturer]")
        return err("Không lưu được giảng viên. Vui lòng thử lại.")
    return ok({"id": str(oid)}) if updated else err("Giảng viên không tồn tại.", "NOT_FOUND")


async def reset_password(
    db: AsyncDatabase[Doc], kind: Literal["student", "lecturer"], profile_id: str, actor: CurrentUser, now: datetime
) -> Doc:
    """Đặt lại mật khẩu (mật khẩu tạm NGẪU NHIÊN, không quay về mật khẩu ban đầu đoán được) + cờ bắt đổi, hạn 14 ngày +
    THU HỒI mọi phiên + gỡ khóa tạm đăng nhập + báo cho chính người đó. Nhật ký KHÔNG ghi mật khẩu."""
    oid = to_object_id(profile_id)
    if oid is None:
        return err("Người dùng không tồn tại.", "NOT_FOUND")
    collection, code_field, _ = _KIND[kind]
    profile = await db[collection].find_one({"_id": oid}, {"userId": 1, code_field: 1})
    if profile is None:
        return err("Người dùng không tồn tại.", "NOT_FOUND")
    username: str = profile[code_field]
    temp_password = generate_temp_password()
    password_hash = await hash_password(temp_password)  # scrypt TRƯỚC transaction (chạy lại không băm lại)
    user_id = profile["userId"]
    target_type = "Student" if kind == "student" else "Lecturer"

    # Đổi mật khẩu + thu hồi phiên + gỡ khóa tạm + nhật ký trong 1 TRANSACTION (review T6.05): bản cũ đổi mật khẩu
    # trước rồi mới ghi nhật ký — ghi nhật ký lỗi thì mật khẩu đã đổi mà PĐT không thấy mật khẩu tạm → SV bị khóa ngoài.
    expires_at = now + timedelta(days=INITIAL_PASSWORD_DAYS)

    async def tx(s: AsyncClientSession) -> bool:
        ts = timestamp()
        updated = await apply_new_password(db, user_id, password_hash, now=now, session=s, must_change_until=expires_at)
        if updated is None:
            return False
        meta = {"code": username, "action": "reset-password"}
        await db["auditlogs"].insert_one(audit(actor, "admin.update", target_type, oid, meta, ts), session=s)
        return True

    try:
        if not await with_transaction(tx):
            return err("Người dùng không tồn tại.", "NOT_FOUND")
    except PyMongoError:
        logger.exception("[reset_password]")
        return err("Không đặt lại được mật khẩu. Vui lòng thử lại.")
    # Báo cho CHÍNH người bị đặt lại (T4.07): nếu không phải họ yêu cầu thì biết để báo Phòng Đào tạo
    await notify(
        db,
        [profile["userId"]],
        "account.password_reset",
        "Mật khẩu của bạn đã được đặt lại",
        now,
        body=(
            "Phòng Đào tạo đã đặt lại mật khẩu tài khoản này. Hãy đổi sang mật khẩu riêng ngay sau khi đăng nhập. "
            "Nếu bạn không yêu cầu, hãy liên hệ Phòng Đào tạo."
        ),
        href="/sinh-vien/tai-khoan" if kind == "student" else "/giang-vien/tai-khoan",
    )
    return ok({"username": username, "tempPassword": temp_password, "expiresAt": iso_js(expires_at)})


# ---------------------------------------------------------------- T11.03: hộp "Email & ngày sinh"
#
# RIÊNG khỏi form sửa hồ sơ (RT2): danh sách + golden cấm khóa thừa nên form sửa không có đường đọc email, bấm "Lưu" ở
# đó từng sẽ xóa mất email. Ở đây có GET riêng, ghi vào `user` (email là unique index của tài khoản), không đụng hồ sơ.

type Kind = Literal["student", "lecturer"]
_KIND: dict[str, tuple[str, str, str]] = {
    "student": ("students", "studentCode", "Student"),
    "lecturer": ("lecturers", "lecturerCode", "Lecturer"),
}


async def _profile_and_user(db: AsyncDatabase[Doc], kind: Kind, profile_id: str) -> tuple[Doc, Doc] | None:
    collection, _, _ = _KIND[kind]
    oid = to_object_id(profile_id)
    profile = await db[collection].find_one({"_id": oid}) if oid else None
    user = await db["user"].find_one({"_id": profile["userId"]}) if profile else None
    return (profile, user) if profile and user else None


def _public_email(user: Doc) -> str | None:
    email = str(user.get("email") or "")
    return None if not email or email.endswith(".local") else email


async def get_contact(db: AsyncDatabase[Doc], kind: Kind, profile_id: str, now: datetime) -> Doc:
    found = await _profile_and_user(db, kind, profile_id)
    if found is None:
        return err("Người dùng không tồn tại.", "NOT_FOUND")
    profile, user = found
    state = account_state(user, now)
    expires = user.get("initialPasswordExpiresAt")
    activated = user.get("activatedAt")
    return ok(
        {
            "code": profile[_KIND[kind][1]],
            "fullName": profile["fullName"],
            "email": _public_email(user),
            "dateOfBirth": user.get("dateOfBirth"),
            "state": state,
            "expiresAt": iso_js(expires) if state != "active" and expires else None,
            "activatedAt": iso_js(activated) if state == "active" and activated else None,
        }
    )


async def update_contact(
    db: AsyncDatabase[Doc], kind: Kind, profile_id: str, data: ContactInput, actor: CurrentUser, now: datetime
) -> Doc:
    """Email + ngày sinh + nhật ký (chỉ "có đổi", KHÔNG giá trị) + thông báo cho chính người đó, trong 1 transaction."""
    found = await _profile_and_user(db, kind, profile_id)
    if found is None:
        return err("Người dùng không tồn tại.", "NOT_FOUND")
    profile, user = found
    # Chỉ kiểm miền khi email ĐỔI: đổi/bỏ `EDU_EMAIL_DOMAINS` vẫn sửa được ngày sinh của người đang có email (review L4)
    bad_email = edu_email_error(data.email) if data.email != user.get("email") else None
    if bad_email:
        return bad_email
    _, code_field, target_type = _KIND[kind]
    code = str(profile[code_field])
    email = data.email or internal_email(code)
    # email nội bộ cũ của dữ liệu mẫu (`@demo.lotrinh.local`) → để trống coi như không đổi gì
    email_changed = email != user.get("email") and not (not data.email and _public_email(user) is None)
    dob_changed = data.dateOfBirth != user.get("dateOfBirth")
    if not email_changed and not dob_changed:
        return ok({"changed": False})

    async def tx(s: AsyncClientSession) -> None:
        update: Doc = {"dateOfBirth": data.dateOfBirth, "updatedAt": now}
        if email_changed:
            update["email"] = email
        await db["user"].update_one({"_id": user["_id"]}, {"$set": update}, session=s)
        if email_changed:
            await cancel_open_resets(db, user["_id"], s)
        meta = {"code": code, "emailChanged": email_changed, "dateOfBirthChanged": dob_changed}
        await db["auditlogs"].insert_one(
            audit(actor, "admin.update", target_type, profile["_id"], meta, timestamp()), session=s
        )
        await db["notifications"].insert_one(
            notification_doc(
                user["_id"],
                "account.contact_changed",
                "Thông tin liên hệ của tài khoản vừa được cập nhật",
                now,
                body="Email trường cấp hoặc ngày sinh của tài khoản vừa được cập nhật. "
                "Nếu bạn không yêu cầu, hãy báo người đã cấp tài khoản Ntt.site.",
                href="/sinh-vien/tai-khoan" if kind == "student" else "/giang-vien/tai-khoan",
            ),
            session=s,
        )

    try:
        await with_transaction(tx)
    except PyMongoError as e:
        if duplicate_field(e) == "email":
            return err(EMAIL_TAKEN_MESSAGE, "EMAIL_TAKEN")  # KHÔNG log lỗi: chuỗi E11000 chứa địa chỉ
        logger.error("[update_contact] %s", type(e).__name__)
        return err("Không lưu được thông tin liên hệ. Vui lòng thử lại.")
    return ok({"changed": True})
