"""Quản trị học kỳ (Phase 4-D đọc, 5-A ghi) — chỉ admin."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query

from app.api.deps import DbDep, require_role
from app.core.result import ok
from app.schemas.admin import SemesterInput
from app.schemas.auth import CurrentUser
from app.services import semester_service

router = APIRouter(prefix="/admin", tags=["admin-semesters"])

AdminDep = Annotated[CurrentUser, Depends(require_role("admin"))]
Q = Annotated[str, Query(max_length=100)]
Page = Annotated[int, Query(ge=1, le=10_000)]
PageSize = Annotated[int, Query(alias="pageSize", ge=1, le=200)]


@router.get("/semesters")
async def semesters(_user: AdminDep, db: DbDep, q: Q = "", page: Page = 1, page_size: PageSize = 20) -> dict[str, Any]:
    return ok(await semester_service.list_semesters(db, q.strip(), page, page_size))


@router.get("/semester-options")
async def semester_options(_user: AdminDep, db: DbDep) -> dict[str, Any]:
    return ok(await semester_service.list_semester_options(db))


# ---------------------------------------------------------------- T6.05 gói A: GHI


@router.post("/semesters")
async def create_semester(body: SemesterInput, user: AdminDep, db: DbDep) -> dict[str, Any]:
    return await semester_service.save_semester(db, None, body, user)


@router.put("/semesters/{semester_id}")
async def update_semester(semester_id: str, body: SemesterInput, user: AdminDep, db: DbDep) -> dict[str, Any]:
    return await semester_service.save_semester(db, semester_id, body, user)


@router.delete("/semesters/{semester_id}")
async def delete_semester(semester_id: str, user: AdminDep, db: DbDep) -> dict[str, Any]:
    return await semester_service.delete_semester(db, semester_id, user)
