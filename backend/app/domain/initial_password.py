"""MẬT KHẨU BAN ĐẦU (T11.03) — hàm thuần.

Mật khẩu ban đầu = tiền tố cấu hình + ngày sinh ddMMyyyy: ĐOÁN ĐƯỢC (mã SV tuần tự, ngày sinh ~365–730 khả năng; khóa
tạm 5 lần/15 phút cho đoán 480 lần/ngày → dò hết 1 năm sinh trong ~18 giờ). Vì vậy nó chỉ để vào LẦN ĐẦU:
  - bắt đổi ngay (chặn ở API), phiên lúc còn cờ sống tối đa 30 phút;
  - hết hạn sau 14 ngày;
  - sai CỘNG DỒN 10 lần là vô hiệu (bộ đếm không tự đặt lại như khóa tạm) — phần phòng thủ chính.
Cùng quy tắc cho mật khẩu tạm ngẫu nhiên do PĐT cấp / đặt lại.
"""

import re
import unicodedata
from datetime import date, datetime
from typing import Any, Literal

INITIAL_PASSWORD_DAYS = 14
MAX_INITIAL_FAILURES = 10
FLAGGED_SESSION_MINUTES = 30

type AccountState = Literal["active", "pending", "expired", "voided"]


def initial_password(prefix: str, dob: date) -> str:
    return f"{prefix}{dob:%d%m%Y}"


def parse_dob(value: str | None) -> date | None:
    """Ngày sinh lưu dạng "YYYY-MM-DD" (không giờ, không múi giờ)."""
    return date.fromisoformat(value) if value else None


def weak_reason(password: str, *, username: str, dob: date | None, prefix: str) -> str | None:
    """Lý do từ chối mật khẩu mới (câu tiếng Việt), `None` = chấp nhận. Không phân biệt hoa thường; bỏ dấu ngăn cách
    trước khi tìm ngày sinh ("05/03/2006", "2006-03-05")."""
    text = unicodedata.normalize("NFKC", password).casefold()
    if prefix and text.startswith(prefix.casefold()):
        return "Mật khẩu mới không được bắt đầu giống mật khẩu ban đầu."
    if username and username.casefold() in text:
        return "Mật khẩu mới không được chứa mã đăng nhập của bạn."
    if dob is not None:
        compact = re.sub(r"[^0-9a-z]", "", text)
        for form in (f"{dob:%d%m%Y}", f"{dob:%Y%m%d}", f"{dob:%d%m%y}"):
            if form in compact:
                return "Mật khẩu mới không được chứa ngày sinh của bạn."
    return None


def account_state(user: dict[str, Any], now: datetime) -> AccountState:
    """Trạng thái kích hoạt để PĐT thấy. Tài khoản cũ / mẫu (không có trường nào) = đã dùng bình thường."""
    if not user.get("mustChangePassword", False):
        return "active"
    if user.get("initialPasswordVoided", False) or user.get("initialPasswordFailures", 0) >= MAX_INITIAL_FAILURES:
        return "voided"
    expires = user.get("initialPasswordExpiresAt")
    return "expired" if expires is not None and expires <= now else "pending"
