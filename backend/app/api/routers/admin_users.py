"""Quản trị sinh viên / giảng viên (Phase 4-D đọc, 5-C tạo/sửa/đặt lại mật khẩu) — chỉ admin."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query

from app.api.deps import DbDep, NowDep, require_role
from app.core.result import ok
from app.schemas.admin import (
    ContactInput,
    LecturerCreateInput,
    LecturerUpdateInput,
    StudentCreateInput,
    StudentUpdateInput,
)
from app.schemas.auth import CurrentUser
from app.services import user_admin_service

router = APIRouter(prefix="/admin", tags=["admin-users"])

AdminDep = Annotated[CurrentUser, Depends(require_role("admin"))]
Q = Annotated[str, Query(max_length=100)]
Page = Annotated[int, Query(ge=1, le=10_000)]
PageSize = Annotated[int, Query(alias="pageSize", ge=1, le=200)]


@router.get("/students")
async def students(_user: AdminDep, db: DbDep, q: Q = "", page: Page = 1, page_size: PageSize = 20) -> dict[str, Any]:
    return ok(await user_admin_service.list_students(db, q.strip(), page, page_size))


@router.get("/lecturers")
async def lecturers(_user: AdminDep, db: DbDep, q: Q = "", page: Page = 1, page_size: PageSize = 20) -> dict[str, Any]:
    return ok(await user_admin_service.list_lecturers(db, q.strip(), page, page_size))


@router.get("/user-options")
async def user_options(_user: AdminDep, db: DbDep) -> dict[str, Any]:
    return ok(await user_admin_service.list_major_and_faculty_options(db))


@router.get("/account-policy")
async def account_policy(_user: AdminDep) -> dict[str, Any]:
    """Quy tắc tài khoản cho giao diện (T11.03): có mật khẩu ban đầu theo ngày sinh không, tên miền email, hạn."""
    return ok(user_admin_service.account_policy())


@router.get("/students/{student_id}/contact")
async def student_contact(student_id: str, _user: AdminDep, db: DbDep, now: NowDep) -> dict[str, Any]:
    return await user_admin_service.get_contact(db, "student", student_id, now)


@router.get("/lecturers/{lecturer_id}/contact")
async def lecturer_contact(lecturer_id: str, _user: AdminDep, db: DbDep, now: NowDep) -> dict[str, Any]:
    return await user_admin_service.get_contact(db, "lecturer", lecturer_id, now)


# ---------------------------------------------------------------- T6.05 gói C: GHI
# Mật khẩu tạm chỉ trả về ĐÚNG 1 lần trong phản hồi (Next hiển thị cho PĐT), không lưu dạng rõ ở đâu.


@router.post("/students")
async def create_student(body: StudentCreateInput, user: AdminDep, db: DbDep, now: NowDep) -> dict[str, Any]:
    return await user_admin_service.create_student(db, body, user, now)


@router.put("/students/{student_id}")
async def update_student(student_id: str, body: StudentUpdateInput, user: AdminDep, db: DbDep) -> dict[str, Any]:
    return await user_admin_service.update_student(db, student_id, body, user)


@router.post("/lecturers")
async def create_lecturer(body: LecturerCreateInput, user: AdminDep, db: DbDep, now: NowDep) -> dict[str, Any]:
    return await user_admin_service.create_lecturer(db, body, user, now)


@router.put("/lecturers/{lecturer_id}")
async def update_lecturer(lecturer_id: str, body: LecturerUpdateInput, user: AdminDep, db: DbDep) -> dict[str, Any]:
    return await user_admin_service.update_lecturer(db, lecturer_id, body, user)


@router.put("/students/{student_id}/contact")
async def update_student_contact(
    student_id: str, body: ContactInput, user: AdminDep, db: DbDep, now: NowDep
) -> dict[str, Any]:
    return await user_admin_service.update_contact(db, "student", student_id, body, user, now)


@router.put("/lecturers/{lecturer_id}/contact")
async def update_lecturer_contact(
    lecturer_id: str, body: ContactInput, user: AdminDep, db: DbDep, now: NowDep
) -> dict[str, Any]:
    return await user_admin_service.update_contact(db, "lecturer", lecturer_id, body, user, now)


@router.post("/students/{student_id}/reset-password")
async def reset_student_password(student_id: str, user: AdminDep, db: DbDep, now: NowDep) -> dict[str, Any]:
    return await user_admin_service.reset_password(db, "student", student_id, user, now)


@router.post("/lecturers/{lecturer_id}/reset-password")
async def reset_lecturer_password(lecturer_id: str, user: AdminDep, db: DbDep, now: NowDep) -> dict[str, Any]:
    return await user_admin_service.reset_password(db, "lecturer", lecturer_id, user, now)
