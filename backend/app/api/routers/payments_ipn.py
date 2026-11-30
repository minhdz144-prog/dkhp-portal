"""IPN của VNPay (Gđ 14, P3): VNPay gọi GET `https://<miền>/api/thanh-toan/vnpay-ipn?...` (route Next công khai) → Next
chuyển
NGUYÊN chuỗi truy vấn tới đây bằng POST kèm khóa nội bộ (middleware chặn mọi POST không khóa → 403).

KHÔNG cần phiên: người gọi thật là VNPay; ai gửi cũng vậy vì chỉ kết quả MANG CHỮ KÝ hợp lệ mới được ghi (ADR 1). Trả
`{ok, data:
{"RspCode","Message"}}`; route Next trả `data` với HTTP 200 (VNPay đọc `RspCode`; 01/04/97/99 → VNPay thử lại tối đa 10
× 5′).
"""

from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends
from pymongo.asynchronous.database import AsyncDatabase

from app.api.deps import get_db, get_now
from app.core.db import Doc
from app.core.result import ok
from app.schemas.payment import IpnInput
from app.services import payment_service

router = APIRouter(prefix="/payments", tags=["payments-ipn"])


@router.post("/vnpay/ipn")
async def vnpay_ipn(
    body: IpnInput,
    db: Annotated[AsyncDatabase[Doc], Depends(get_db)],
    now: Annotated[datetime, Depends(get_now)],
) -> dict[str, Any]:
    return ok(await payment_service.handle_ipn(db, body.query, now))
