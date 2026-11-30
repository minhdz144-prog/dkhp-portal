"""Thanh toán học phí của SINH VIÊN (Gđ 14, P3) — mọi thao tác theo PHIÊN; lệnh không thuộc SV của phiên → NOT_FOUND.

Cổng GIẢ LẬP (`/me/payments/fake/*`) LUÔN được gắn (bộ rà RBAC thấy) — handler kiểm chế độ SAU `require_role`: chế độ
≠ `fake` → NOT_FOUND (RT15).
"""

from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Request
from pymongo.asynchronous.database import AsyncDatabase

from app.api.deps import client_ip, get_db, get_now, require_role
from app.core.db import Doc
from app.schemas.auth import CurrentUser
from app.schemas.payment import FakeCompleteInput, PaymentCreateInput, PaymentSyncInput
from app.services import payment_service

router = APIRouter(prefix="/me", tags=["me-payments"])

DbDep = Annotated[AsyncDatabase[Doc], Depends(get_db)]
NowDep = Annotated[datetime, Depends(get_now)]
StudentDep = Annotated[CurrentUser, Depends(require_role("student"))]


@router.post("/payments")
async def create_payment(
    body: PaymentCreateInput, request: Request, user: StudentDep, db: DbDep, now: NowDep
) -> dict[str, Any]:
    return await payment_service.create_payment(db, user, body.semesterId, body.expectedAmount, client_ip(request), now)


@router.post("/payments/{txn_ref}/sync")
async def sync_payment(
    txn_ref: str, body: PaymentSyncInput, user: StudentDep, db: DbDep, now: NowDep
) -> dict[str, Any]:
    return await payment_service.sync_payment(db, user, txn_ref, body.returnQuery, now)


@router.get("/payments/fake/{txn_ref}")
async def fake_order(txn_ref: str, user: StudentDep, db: DbDep) -> dict[str, Any]:
    return await payment_service.get_fake_order(db, user, txn_ref)


@router.post("/payments/fake/{txn_ref}/complete")
async def fake_complete(
    txn_ref: str, body: FakeCompleteInput, user: StudentDep, db: DbDep, now: NowDep
) -> dict[str, Any]:
    return await payment_service.complete_fake_payment(db, user, txn_ref, body.outcome, now)
