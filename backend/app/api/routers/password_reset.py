"""Quên mật khẩu (T11.04) — 3 POST, đều đòi khóa nội bộ (chỉ server Next gọi được); không cần đăng nhập.

`flush` do Next gọi bằng `after()` (sau khi đã trả lời người dùng) → phản hồi bước 1 không phụ thuộc việc gửi mail.
"""

from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse
from pymongo.asynchronous.database import AsyncDatabase

from app.api.deps import client_ip, get_db, get_now
from app.core.db import Doc
from app.core.result import ok
from app.schemas.auth import ResetConfirmInput, ResetFlushInput, ResetRequestInput
from app.services import password_reset_service as svc

router = APIRouter(prefix="/auth/password-reset", tags=["auth"])

DbDep = Annotated[AsyncDatabase[Doc], Depends(get_db)]
NowDep = Annotated[datetime, Depends(get_now)]


def _respond(result: dict[str, Any]) -> JSONResponse:
    limited = not result["ok"] and result["code"] == "RATE_LIMITED"
    return JSONResponse(result, status_code=429 if limited else 200)


@router.post("/request")
async def request_reset(body: ResetRequestInput, request: Request, db: DbDep, now: NowDep) -> JSONResponse:
    return _respond(await svc.request_reset(db, body.username, body.previous, client_ip(request), now))


@router.post("/flush")
async def flush(body: ResetFlushInput, db: DbDep, now: NowDep) -> dict[str, Any]:
    await svc.flush(db, body.requestId, now)
    return ok(None)  # không tiết lộ có gửi hay không


@router.post("/confirm")
async def confirm(body: ResetConfirmInput, request: Request, db: DbDep, now: NowDep) -> JSONResponse:
    return _respond(await svc.confirm(db, body.requestId, body.code, body.newPassword, client_ip(request), now))
