"""Quản trị học phần (Phase 4-D đọc, 5-A ghi) — chỉ admin."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query

from app.api.deps import DbDep, require_role
from app.core.result import ok
from app.schemas.admin import CourseInput
from app.schemas.auth import CurrentUser
from app.services import course_service

router = APIRouter(prefix="/admin", tags=["admin-courses"])

AdminDep = Annotated[CurrentUser, Depends(require_role("admin"))]
Q = Annotated[str, Query(max_length=100)]
Page = Annotated[int, Query(ge=1, le=10_000)]
PageSize = Annotated[int, Query(alias="pageSize", ge=1, le=200)]


@router.get("/courses")
async def courses(_user: AdminDep, db: DbDep, q: Q = "", page: Page = 1, page_size: PageSize = 20) -> dict[str, Any]:
    return ok(await course_service.list_courses(db, q.strip(), page, page_size))


@router.get("/course-options")
async def course_options(_user: AdminDep, db: DbDep) -> dict[str, Any]:
    return ok(await course_service.list_course_options(db))


@router.get("/faculty-options")
async def faculty_options(_user: AdminDep, db: DbDep) -> dict[str, Any]:
    return ok(await course_service.list_faculty_options(db))


# ---------------------------------------------------------------- T6.05 gói A: GHI (lỗi nghiệp vụ = 200 + ok:false)


@router.post("/courses")
async def create_course(body: CourseInput, user: AdminDep, db: DbDep) -> dict[str, Any]:
    return await course_service.create_course(db, body, user)


@router.put("/courses/{course_id}")
async def update_course(course_id: str, body: CourseInput, user: AdminDep, db: DbDep) -> dict[str, Any]:
    return await course_service.update_course(db, course_id, body, user)


@router.delete("/courses/{course_id}")
async def delete_course(course_id: str, user: AdminDep, db: DbDep) -> dict[str, Any]:
    return await course_service.delete_course(db, course_id, user)
