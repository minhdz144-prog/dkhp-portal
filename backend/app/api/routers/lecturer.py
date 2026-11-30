"""Khu vực giảng viên: lịch dạy, lớp được phân công, danh sách SV + điểm (Phase 4-C); nhập/khóa điểm ở Phase 5-D.

Phân quyền 2 lớp: `require_role("lecturer")` + THEO ĐỐI TƯỢNG (chỉ lớp có `lecturerId` của mình; lớp người khác → 404
như không tồn tại, chống IDOR).
"""

from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends
from pymongo.asynchronous.database import AsyncDatabase

from app.api.deps import get_db, get_now, require_role
from app.core.db import Doc
from app.core.result import ApiError, ok
from app.schemas.admin import GradeSheetInput
from app.schemas.auth import CurrentUser
from app.services import grade_service, timetable_service

router = APIRouter(prefix="/lecturer", tags=["lecturer"])

DbDep = Annotated[AsyncDatabase[Doc], Depends(get_db)]
NowDep = Annotated[datetime, Depends(get_now)]
LecturerDep = Annotated[CurrentUser, Depends(require_role("lecturer"))]


@router.get("/timetable")
async def timetable(user: LecturerDep, db: DbDep, now: NowDep) -> dict[str, Any]:
    data = await timetable_service.get_lecturer_timetable(db, user, now)
    if data is None:
        raise ApiError(404, "Chưa có học kỳ hiện tại.", "NOT_FOUND")
    return ok(data)


@router.get("/sections")
async def sections(user: LecturerDep, db: DbDep) -> dict[str, Any]:
    return ok(await grade_service.list_lecturer_sections(db, user))


@router.get("/sections/{section_id}")
async def section_roster(section_id: str, user: LecturerDep, db: DbDep) -> dict[str, Any]:
    roster = await grade_service.get_section_roster(db, user, section_id)
    if roster is None:
        raise ApiError(404, "Không tìm thấy lớp học phần.", "NOT_FOUND")
    return ok(roster)


# ---------------------------------------------------------------- T6.05 gói D: GHI — chỉ lớp của CHÍNH giảng viên


@router.put("/sections/{section_id}/grades")
async def save_grades(section_id: str, body: GradeSheetInput, user: LecturerDep, db: DbDep) -> dict[str, Any]:
    return await grade_service.save_grades(db, user, section_id, body)


@router.post("/sections/{section_id}/lock")
async def lock_grades(section_id: str, user: LecturerDep, db: DbDep, now: NowDep) -> dict[str, Any]:
    return await grade_service.lock_grades(db, user, section_id, now)
