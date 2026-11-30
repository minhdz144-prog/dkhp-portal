"""Quản trị đợt đăng ký (Phase 4-D đọc, 5-A ghi) — chỉ admin."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query

from app.api.deps import DbDep, NowDep, require_role
from app.core.result import ok
from app.schemas.admin import RegistrationPeriodInput
from app.schemas.auth import CurrentUser
from app.schemas.common import to_object_id
from app.services import registration_period_service

router = APIRouter(prefix="/admin", tags=["admin-periods"])

AdminDep = Annotated[CurrentUser, Depends(require_role("admin"))]
Q = Annotated[str, Query(max_length=100)]
Page = Annotated[int, Query(ge=1, le=10_000)]
PageSize = Annotated[int, Query(alias="pageSize", ge=1, le=200)]


@router.get("/registration-periods")
async def registration_periods(
    _user: AdminDep,
    db: DbDep,
    now: NowDep,
    semester_id: Annotated[str | None, Query(alias="semesterId", max_length=64)] = None,
    page: Page = 1,
    page_size: PageSize = 20,
) -> dict[str, Any]:
    return ok(
        await registration_period_service.list_registration_periods(db, to_object_id(semester_id), page, page_size, now)
    )


@router.get("/major-options")
async def major_options(_user: AdminDep, db: DbDep) -> dict[str, Any]:
    return ok(await registration_period_service.list_major_options(db))


# ---------------------------------------------------------------- T6.05 gói A: GHI


@router.post("/registration-periods")
async def create_period(body: RegistrationPeriodInput, user: AdminDep, db: DbDep, now: NowDep) -> dict[str, Any]:
    return await registration_period_service.save_registration_period(db, None, body, user, now)


@router.put("/registration-periods/{period_id}")
async def update_period(
    period_id: str, body: RegistrationPeriodInput, user: AdminDep, db: DbDep, now: NowDep
) -> dict[str, Any]:
    return await registration_period_service.save_registration_period(db, period_id, body, user, now)


@router.delete("/registration-periods/{period_id}")
async def delete_period(period_id: str, user: AdminDep, db: DbDep, now: NowDep) -> dict[str, Any]:
    return await registration_period_service.delete_registration_period(db, period_id, user, now)
