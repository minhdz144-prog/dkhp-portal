"""Dependency dùng chung cho router."""

import hmac
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime
from typing import TYPE_CHECKING, Annotated

from fastapi import Depends, Request
from pymongo.asynchronous.database import AsyncDatabase

from app.core.config import settings

if TYPE_CHECKING:
    from app.assistant.llm import LlmProvider
from app.core.db import Doc, get_database
from app.core.result import ApiError
from app.domain.constants import Role
from app.schemas.auth import CurrentUser

SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})
SESSION_COOKIE = "lt_session"


def get_db() -> AsyncDatabase[Doc]:
    return get_database()


def get_llm() -> "LlmProvider | None":
    """Nhà cung cấp model của Trợ lý AI theo cấu hình (`None` = tắt). Kiểm thử ghi đè bằng AI giả có kịch bản riêng."""
    from app.assistant.providers import provider_for  # tránh nạp adapter khi không dùng

    return provider_for(settings)


def get_now() -> datetime:
    """Giờ hiện tại (UTC). Kiểm thử ghi đè bằng giờ cố định → kết quả lặp lại được."""
    return datetime.now(UTC)


def has_internal_key(request: Request) -> bool:
    key = request.headers.get("x-internal-key", "")
    expected = settings.internal_api_key
    # Chưa cấu hình khóa → coi như KHÔNG có (đóng mặc định): mọi yêu cầu ghi bị chặn
    return bool(expected) and hmac.compare_digest(key.encode(), expected.encode())


def client_ip(request: Request) -> str:
    """IP thật của người dùng (cho rate limit đăng nhập).

    Server Next gọi server-to-server nên `request.client` là IP của Next → Next gửi kèm `X-Client-IP`.
    Header này CHỈ được tin khi có khóa nội bộ (người ngoài tự đặt header để né rate limit sẽ không có khóa).
    ⚠ uvicorn phải chạy với `--no-proxy-headers`: mặc định uvicorn tin `X-Forwarded-For` từ 127.0.0.1, mà rewrites
    `/api/py/*` của Next chuyển nguyên header của trình duyệt → `request.client` sẽ là IP do người dùng tự khai.
    """
    forwarded = request.headers.get("x-client-ip")
    if forwarded and has_internal_key(request):
        return forwarded.strip()
    return request.client.host if request.client else "unknown"


def session_token(request: Request) -> str | None:
    """Token phiên từ cookie `lt_session` (server Next chuyển tiếp nguyên cookie của trình duyệt)."""
    return request.cookies.get(SESSION_COOKIE) or None


async def current_user(
    request: Request,
    db: Annotated[AsyncDatabase[Doc], Depends(get_db)],
    now: Annotated[datetime, Depends(get_now)],
) -> CurrentUser:
    """Người dùng đã đăng nhập (đọc phiên từ DB mỗi request) — chưa đăng nhập/phiên hết hạn → 401."""
    from app.services.auth_service import me  # tránh vòng import deps ↔ services

    user = await me(db, session_token(request), now)
    if user is None:
        raise ApiError(401, "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.", "UNAUTHENTICATED")
    return user


DbDep = Annotated[AsyncDatabase[Doc], Depends(get_db)]
NowDep = Annotated[datetime, Depends(get_now)]


PASSWORD_CHANGE_REQUIRED = "Bạn cần đổi mật khẩu lần đầu trước khi dùng tiếp."


def _require_active(user: CurrentUser) -> CurrentUser:
    """Còn cờ "phải đổi mật khẩu" (T11.03) → chỉ `/auth/*` mở. Chặn ở API, không chỉ ở giao diện."""
    if user.get("mustChangePassword", False):
        raise ApiError(403, PASSWORD_CHANGE_REQUIRED, "PASSWORD_CHANGE_REQUIRED")
    return user


async def active_user(user: Annotated[CurrentUser, Depends(current_user)]) -> CurrentUser:
    """Đã đăng nhập (mọi vai trò) VÀ không còn cờ đổi mật khẩu — cho route dùng chung như hồ sơ, thông báo."""
    return _require_active(user)


def require_role(*roles: Role) -> Callable[..., Awaitable[CurrentUser]]:
    """RBAC tầng API — dùng ở MỌI endpoint cần đăng nhập:
    `user: Annotated[CurrentUser, Depends(require_role("admin"))]`.

    Sai vai trò → 403 (cùng câu với `requireRole` của Next). Kiểm VAI TRÒ trước, cờ đổi mật khẩu sau.
    """

    async def dependency(user: Annotated[CurrentUser, Depends(current_user)]) -> CurrentUser:
        if user["role"] not in roles:
            raise ApiError(403, "Bạn không có quyền thực hiện thao tác này.", "FORBIDDEN")
        return _require_active(user)

    return dependency
