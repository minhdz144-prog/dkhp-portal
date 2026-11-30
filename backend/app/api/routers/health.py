"""Kiểm tra sống: kết nối DB + có replica set (bắt buộc để dùng transaction).

`ai` (off | fake | gemini), `mail` (off | fake | smtp), `initialPassword` (off | test | on) CHỈ trả khi request có khóa
nội bộ: `/health` mở công khai qua rewrites `/api/py/health` → không lộ chế độ ra ngoài; E2E / quay video dùng để dừng
sớm nếu backend không phải đồ giả (`scripts/lib/fake-env.mjs`).
"""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Request
from pymongo.asynchronous.database import AsyncDatabase

from app.api.deps import get_db, has_internal_key
from app.core.config import (
    effective_ai_provider,
    effective_mail_provider,
    effective_payment_provider,
    initial_password_mode,
    lottery_key_id,
    payment_key_id,
    settings,
)
from app.core.db import Doc
from app.core.result import ok

router = APIRouter(tags=["health"])


@router.get("/health")
async def health(request: Request, db: Annotated[AsyncDatabase[Doc], Depends(get_db)]) -> dict[str, Any]:
    hello = await db.client.admin.command("hello")
    data: dict[str, Any] = {"db": db.name, "replicaSet": bool(hello.get("setName"))}
    if has_internal_key(request):
        data["ai"] = effective_ai_provider(settings)
        data["mail"] = effective_mail_provider(settings)
        data["initialPassword"] = initial_password_mode(settings)
        data["randomness"] = settings.public_randomness  # Gđ 12: E2E / quay video từ chối backend gọi drand thật
        data["lotteryKey"] = lottery_key_id(settings)  # mã nhận dạng khóa bốc thăm (không lộ khóa)
        data["payment"] = effective_payment_provider(settings)  # Gđ 14: E2E từ chối backend nối VNPay thật
        data["paymentKey"] = payment_key_id(settings)  # mã nhận dạng bí mật VNPay đang dùng (không lộ bí mật)
    return ok(data)
