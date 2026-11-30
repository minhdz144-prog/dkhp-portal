"""Tiện ích chung cho các thao tác GHI của quản trị/giảng viên (T6.05).

- `timestamp()`: giờ thật cho createdAt/updatedAt, cắt về mili giây như BSON — **mọi lệnh cập nhật phải đặt
  `updatedAt`** (Mongoose `timestamps` làm ngầm; bài học T6.03: "Đồng bộ sĩ số" dựa vào `updatedAt` của lớp).
- `audit()`: 1 bản ghi AuditLog cùng cấu trúc Mongoose tạo (ghi TRONG transaction của thao tác).
- `js_num()`: số nguyên dạng float (4.0) lưu thành int như driver Node (Mongoose lưu `4`, không phải `4.0`).
"""

from datetime import UTC, datetime
from typing import Any, Literal

from bson import ObjectId
from pymongo.errors import PyMongoError

from app.core.db import Doc
from app.schemas.auth import CurrentUser
from app.schemas.common import to_object_id

AuditAction = Literal[
    "grade.update",
    "grade.lock",
    "admin.create",
    "admin.update",
    "admin.delete",
    "admin.reconcile",
    "assistant.consent.grant",
    "assistant.consent.withdraw",
    "account.export",
    "account.initial_password_voided",
    "account.password_reset_self",
    # Gđ 12 — đợt nguyện vọng: chốt danh sách · phân bổ (tính + giữ chỗ) · ghi xong · dừng ghi và trả chỗ
    "admin.allocation_freeze",
    "admin.allocation_run",
    "admin.allocation_apply",
    "admin.allocation_stop",
    # Gđ 13 — hủy lớp học phần (lệnh 1: đổi trạng thái; dọn từng SV ghi `enrollment.cancel` / `waitlist.leave` thô)
    "admin.cancel_class",
    # Gđ 14 — học phí: SV tạo lệnh · hệ thống xác nhận (đã trả / thất bại / đối soát / hết hạn) · PĐT đánh dấu đã hoàn
    # tay
    "payment.create",
    "payment.paid",
    "payment.failed",
    "payment.review",
    "payment.expire",
    "admin.tuition_refund",
]


def system_audit(
    action: AuditAction, target_type: str, target_id: ObjectId | None, metadata: dict[str, Any], ts: datetime
) -> Doc:
    """Nhật ký do HỆ THỐNG ghi (không có người dùng — vd. xác nhận thanh toán từ IPN/querydr): `actorId: None`,
    `actorRole: "system"`. (`audit()` đòi `CurrentUser`.)"""
    return {
        "actorId": None,
        "actorRole": "system",
        "action": action,
        "targetType": target_type,
        "targetId": target_id,
        "metadata": metadata,
        "createdAt": ts,
    }


def timestamp() -> datetime:
    now = datetime.now(UTC)
    return now.replace(microsecond=now.microsecond // 1000 * 1000)


def is_duplicate_key(e: BaseException) -> bool:
    return isinstance(e, PyMongoError) and getattr(e, "code", None) == 11000


def duplicate_field(e: BaseException) -> str | None:
    """Trường của unique index bị trùng (E11000) — phân biệt trùng email với trùng tên đăng nhập. KHÔNG đọc giá trị."""
    if not is_duplicate_key(e):
        return None
    details = getattr(e, "details", None) or {}
    return next(iter(details.get("keyPattern") or {}), None)


def js_num(value: float | int | None) -> float | int | None:
    if isinstance(value, float) and value.is_integer():
        return int(value)
    return value


def audit(
    actor: CurrentUser,
    action: AuditAction,
    target_type: str,
    target_id: ObjectId | None,
    metadata: dict[str, Any],
    ts: datetime | None = None,
) -> Doc:
    return {
        "actorId": to_object_id(actor["id"]),
        "actorRole": actor["role"],
        "action": action,
        "targetType": target_type,
        "targetId": target_id,
        "metadata": metadata,
        "createdAt": ts or timestamp(),
    }
