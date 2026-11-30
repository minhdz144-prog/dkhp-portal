"""Đăng nhập, đăng xuất, phiên, đổi mật khẩu (Phase 2).

`POST /auth/login` chỉ nhận từ server Next (middleware đòi `X-Internal-Key` cho mọi phương thức ghi) → trình duyệt
không gọi thẳng được; Next đặt cookie `lt_session` (httpOnly) sau khi nhận token.
"""

from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse
from pymongo.asynchronous.database import AsyncDatabase

from app.api.deps import client_ip, current_user, get_db, get_now, session_token
from app.core.db import Doc
from app.core.result import ok
from app.schemas.auth import ChangePasswordInput, CurrentUser, LoginInput
from app.services import auth_service

router = APIRouter(prefix="/auth", tags=["auth"])

DbDep = Annotated[AsyncDatabase[Doc], Depends(get_db)]
NowDep = Annotated[datetime, Depends(get_now)]

# Mã HTTP theo mã lỗi (thân vẫn là envelope) — giống Better Auth: sai thông tin 401, quá nhiều lần 429
_LOGIN_STATUS = {"INVALID_CREDENTIALS": 401, "RATE_LIMITED": 429, "ACCOUNT_LOCKED": 429, "NO_ROLE": 403}


@router.post("/login")
async def login(body: LoginInput, request: Request, db: DbDep, now: NowDep) -> JSONResponse:
    result = await auth_service.login(db, body.username, body.password, client_ip(request), now)
    status = 200 if result["ok"] else _LOGIN_STATUS.get(result["code"], 400)
    return JSONResponse(result, status_code=status)


@router.post("/logout")
async def logout(request: Request, db: DbDep) -> dict[str, Any]:
    return await auth_service.logout(db, session_token(request))


@router.get("/me")
async def me(user: Annotated[CurrentUser, Depends(current_user)]) -> dict[str, Any]:
    return ok(user)


@router.post("/change-password")
async def change_password(
    body: ChangePasswordInput,
    db: DbDep,
    now: NowDep,
    user: Annotated[CurrentUser, Depends(current_user)],
) -> dict[str, Any]:
    # Trả token MỚI (chỉ server Next nhận được — POST cần khóa nội bộ) → Next đặt lại cookie `lt_session`
    return await auth_service.change_password(db, user, body.currentPassword, body.newPassword, now)
