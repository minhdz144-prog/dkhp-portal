"""Công nợ học phí (Gđ 14, P2 — CHỈ ĐỌC) — chỉ Phòng Đào tạo. Sổ cái TÍNH ở `tuition_service` (không ghi khi
đăng ký)."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query

from app.api.deps import DbDep, NowDep, require_role
from app.core.result import ApiError, ok
from app.schemas.admin import TuitionRefundInput
from app.schemas.auth import CurrentUser
from app.services import tuition_service
from app.services.tuition_service import TuitionLoc

router = APIRouter(prefix="/admin", tags=["admin-tuition"])

AdminDep = Annotated[CurrentUser, Depends(require_role("admin"))]
SemesterQ = Annotated[str | None, Query(alias="semesterId", max_length=64)]
Q = Annotated[str, Query(max_length=100)]
Page = Annotated[int, Query(ge=1, le=10_000)]
PageSize = Annotated[int, Query(alias="pageSize", ge=1, le=200)]
NOT_FOUND = "Học kỳ không tồn tại."


@router.get("/tuition")
async def tuition_accounts(
    _user: AdminDep,
    db: DbDep,
    semester_id: SemesterQ = None,
    q: Q = "",
    loc: TuitionLoc = "tat-ca",
    page: Page = 1,
    page_size: PageSize = 20,
) -> dict[str, Any]:
    data = await tuition_service.list_tuition_accounts(db, semester_id, q, loc, page, page_size)
    if data is None:
        raise ApiError(404, NOT_FOUND, "NOT_FOUND")
    return ok(data)


@router.get("/tuition/export")
async def tuition_export(_user: AdminDep, db: DbDep, semester_id: SemesterQ = None) -> dict[str, Any]:
    data = await tuition_service.export_tuition_accounts(db, semester_id)
    if data is None:
        raise ApiError(404, NOT_FOUND, "NOT_FOUND")
    return ok(data)


@router.post("/tuition/refunds")
async def tuition_refund(body: TuitionRefundInput, user: AdminDep, db: DbDep, now: NowDep) -> dict[str, Any]:
    """P3: đánh dấu đã hoàn tay phần thừa (về đúng nguồn đã thanh toán)."""
    return await tuition_service.mark_refund(db, user, body, now)
