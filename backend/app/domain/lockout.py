"""Chính sách KHÓA TẠM tài khoản khi đăng nhập sai nhiều lần (thay captcha) — bản Python của `src/lib/auth-lockout.ts`.

- Sai liên tiếp MAX_FAILED lần trong cửa sổ FAILURE_WINDOW → khóa LOCK_MINUTES phút.
- Lần sai cách lần sai trước quá cửa sổ → đếm lại từ 1. Đăng nhập đúng → xóa trạng thái.
"""

import math
from datetime import datetime, timedelta
from typing import NotRequired, TypedDict

MAX_FAILED = 5
LOCK_MINUTES = 15
FAILURE_WINDOW_MINUTES = 15


class LockState(TypedDict):
    failedCount: int
    lastFailedAt: NotRequired[datetime | None]
    lockedUntil: NotRequired[datetime | None]


class LockCheck(TypedDict):
    locked: bool
    retryAfterSeconds: int


def check_lock(state: LockState | None, now: datetime) -> LockCheck:
    locked_until = state.get("lockedUntil") if state else None
    if locked_until is None or locked_until <= now:
        return {"locked": False, "retryAfterSeconds": 0}
    return {"locked": True, "retryAfterSeconds": math.ceil((locked_until - now).total_seconds())}


def register_failure(state: LockState | None, now: datetime) -> LockState:
    """Trạng thái mới sau 1 lần đăng nhập sai."""
    last = state.get("lastFailedAt") if state else None
    locked_until = state.get("lockedUntil") if state else None
    within_window = last is not None and now - last <= timedelta(minutes=FAILURE_WINDOW_MINUTES)
    lock_expired = locked_until is not None and locked_until <= now
    failed = (state["failedCount"] if state else 0) + 1 if within_window and not lock_expired else 1
    return {
        "failedCount": failed,
        "lastFailedAt": now,
        "lockedUntil": now + timedelta(minutes=LOCK_MINUTES) if failed >= MAX_FAILED else None,
    }


def format_retry_after(seconds: int) -> str:
    """ "15 phút" / "1 phút"."""
    return f"{max(1, math.ceil(seconds / 60))} phút"
