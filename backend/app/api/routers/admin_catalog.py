"""Quản trị khoa – ngành, chương trình đào tạo (Phase 4-D đọc, 5-A sửa ngành) — chỉ admin."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query

from app.api.deps import DbDep, require_role
from app.core.result import ok
from app.schemas.admin import MajorUpdateInput
from app.schemas.auth import CurrentUser
from app.services import catalog_admin_service

router = APIRouter(prefix="/admin", tags=["admin-catalog"])

AdminDep = Annotated[CurrentUser, Depends(require_role("admin"))]
Q = Annotated[str, Query(max_length=100)]
Page = Annotated[int, Query(ge=1, le=10_000)]
PageSize = Annotated[int, Query(alias="pageSize", ge=1, le=200)]


@router.get("/catalog")
async def catalog(_user: AdminDep, db: DbDep, q: Q = "") -> dict[str, Any]:
    return ok(await catalog_admin_service.get_catalog(db, q.strip()))


@router.get("/curricula")
async def curricula(_user: AdminDep, db: DbDep) -> dict[str, Any]:
    return ok(await catalog_admin_service.list_curricula(db))


# ---------------------------------------------------------------- T6.05 gói A: GHI


@router.put("/majors/{major_id}")
async def update_major(major_id: str, body: MajorUpdateInput, user: AdminDep, db: DbDep) -> dict[str, Any]:
    return await catalog_admin_service.update_major(db, major_id, body, user)
