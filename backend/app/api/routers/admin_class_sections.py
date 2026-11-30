"""Quản trị lớp học phần (Phase 4-D đọc, 5-B ghi/đồng bộ sĩ số) — chỉ admin."""

from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Query

from app.api.deps import DbDep, NowDep, require_role
from app.core.result import ApiError, ok
from app.schemas.admin import ClassCancelInput, ClassSectionInput
from app.schemas.auth import CurrentUser
from app.schemas.common import to_object_id
from app.services import class_cancel_service, class_section_service, grade_service

router = APIRouter(prefix="/admin", tags=["admin-class-sections"])

AdminDep = Annotated[CurrentUser, Depends(require_role("admin"))]
Q = Annotated[str, Query(max_length=100)]
Page = Annotated[int, Query(ge=1, le=10_000)]
PageSize = Annotated[int, Query(alias="pageSize", ge=1, le=200)]


@router.get("/semester-resolve")
async def semester_resolve(
    _user: AdminDep, db: DbDep, semester_id: Annotated[str | None, Query(alias="semesterId", max_length=64)] = None
) -> dict[str, Any]:
    return ok(await class_section_service.resolve_semester_id(db, semester_id))


@router.get("/class-sections")
async def class_sections(
    _user: AdminDep,
    db: DbDep,
    semester_id: Annotated[str, Query(alias="semesterId", max_length=64)],
    q: Q = "",
    page: Page = 1,
    page_size: PageSize = 20,
    view: Literal["all", "below_min", "cancelled"] = "all",
) -> dict[str, Any]:
    oid = to_object_id(semester_id)
    if oid is None:
        raise ApiError(404, "Học kỳ không tồn tại.", "NOT_FOUND")
    return ok(await class_section_service.list_class_sections(db, oid, q.strip(), page, page_size, view=view))


@router.get("/class-sections/cancel-window")
async def cancel_window(
    _user: AdminDep, db: DbDep, now: NowDep, semester_id: Annotated[str, Query(alias="semesterId", max_length=64)]
) -> dict[str, Any]:
    """Gđ 13: hủy lớp được lúc này không — CÙNG điều kiện thời gian của lệnh hủy (trang hiện câu + tắt nút)."""
    oid = to_object_id(semester_id)
    semester = await db["semesters"].find_one({"_id": oid}) if oid else None
    if semester is None:
        raise ApiError(404, "Học kỳ không tồn tại.", "NOT_FOUND")
    return ok(await class_cancel_service.cancel_window(db, semester, now))


@router.get("/lecturer-options")
async def lecturer_options(_user: AdminDep, db: DbDep) -> dict[str, Any]:
    return ok(await class_section_service.list_lecturer_options(db))


@router.get("/class-sections/{section_id}/roster")
async def section_roster(section_id: str, user: AdminDep, db: DbDep) -> dict[str, Any]:
    roster = await grade_service.get_section_roster_for_admin(db, user, section_id)
    if roster is None:
        raise ApiError(404, "Không tìm thấy lớp học phần.", "NOT_FOUND")
    return ok(roster)


# ---------------------------------------------------------------- T6.05 gói B: GHI


@router.post("/class-sections")
async def create_section(body: ClassSectionInput, user: AdminDep, db: DbDep, now: NowDep) -> dict[str, Any]:
    return await class_section_service.save_class_section(db, None, body, user, now)


@router.put("/class-sections/{section_id}")
async def update_section(
    section_id: str, body: ClassSectionInput, user: AdminDep, db: DbDep, now: NowDep
) -> dict[str, Any]:
    return await class_section_service.save_class_section(db, section_id, body, user, now)


@router.delete("/class-sections/{section_id}")
async def delete_section(section_id: str, user: AdminDep, db: DbDep) -> dict[str, Any]:
    return await class_section_service.delete_class_section(db, section_id, user)


@router.post("/class-sections/{section_id}/cancel")
async def cancel_section(
    section_id: str, body: ClassCancelInput, user: AdminDep, db: DbDep, now: NowDep
) -> dict[str, Any]:
    """Gđ 13 — LỆNH 1: đổi `open → cancelled` nguyên tử (CAS kèm sĩ số lúc xem). KHÔNG dọn SV."""
    return await class_cancel_service.cancel_class_section(db, section_id, body, user, now)


@router.post("/class-sections/{section_id}/cancel/continue")
async def continue_cancel(section_id: str, user: AdminDep, db: DbDep, now: NowDep) -> dict[str, Any]:
    """Gđ 13 — LỆNH 2: dọn tiếp (khóa thuê, gọi lại tới khi `done`). KHÔNG nhận thân: lý do lấy từ bản đã lưu."""
    return await class_cancel_service.continue_cancel(db, section_id, user, now)


@router.post("/semesters/{semester_id}/reconcile-seats")
async def reconcile(semester_id: str, user: AdminDep, db: DbDep, now: NowDep) -> dict[str, Any]:
    return await class_section_service.reconcile_seat_counts(db, semester_id, user, now)
