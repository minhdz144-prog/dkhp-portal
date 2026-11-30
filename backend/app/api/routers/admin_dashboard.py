"""Bảng điều khiển + nhật ký thao tác của Phòng Đào tạo (Phase 4-D) — chỉ admin."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query

from app.api.deps import DbDep, require_role
from app.core.result import ok
from app.schemas.auth import CurrentUser
from app.services import dashboard_service

router = APIRouter(prefix="/admin", tags=["admin-dashboard"])

AdminDep = Annotated[CurrentUser, Depends(require_role("admin"))]
Q = Annotated[str, Query(max_length=100)]
Page = Annotated[int, Query(ge=1, le=10_000)]
PageSize = Annotated[int, Query(alias="pageSize", ge=1, le=200)]


@router.get("/dashboard")
async def dashboard(_user: AdminDep, db: DbDep) -> dict[str, Any]:
    return ok(await dashboard_service.get_dashboard(db))


@router.get("/audit-logs")
async def audit_logs(
    _user: AdminDep,
    db: DbDep,
    group: Annotated[str, Query(pattern="^(all|enrollment|grade|admin|payment)$")] = "all",
    page: Page = 1,
    page_size: PageSize = 30,
) -> dict[str, Any]:
    return ok(await dashboard_service.list_audit_logs(db, group, page, page_size))
