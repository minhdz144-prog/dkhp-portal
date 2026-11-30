"""Đăng ký / hủy học phần, danh sách chờ, bảng đăng ký của sinh viên (Phase 3).

Mọi endpoint: `require_role("student")` (RBAC tầng API) — tầng Next vẫn `requireRole("student")` ở Server Action.
Ghi (POST/DELETE) chỉ nhận từ server Next (middleware đòi `X-Internal-Key`). Lỗi nghiệp vụ = HTTP 200 + `ok: false`
kèm mã (`PERIOD_NOT_OPEN`, `CLASS_FULL`…) — giống hệt `ServiceResult` của bản TS.
"""

from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from pymongo.asynchronous.database import AsyncDatabase

from app.api.deps import get_db, get_now, require_role
from app.core.db import Doc
from app.core.result import ApiError, ok
from app.schemas.auth import CurrentUser
from app.schemas.common import to_object_id
from app.services import enrollment_service
from app.services.registration_board_service import get_registration_board

router = APIRouter(prefix="/me", tags=["enrollment"])

DbDep = Annotated[AsyncDatabase[Doc], Depends(get_db)]
NowDep = Annotated[datetime, Depends(get_now)]
StudentDep = Annotated[CurrentUser, Depends(require_role("student"))]


class SectionInput(BaseModel):
    classSectionId: str = Field(min_length=1, max_length=64)


@router.get("/registration-board")
async def registration_board(
    user: StudentDep,
    db: DbDep,
    now: NowDep,
    semester_id: Annotated[str | None, Query(alias="semesterId", max_length=64)] = None,
) -> dict[str, Any]:
    board = await get_registration_board(db, user, now, to_object_id(semester_id) if semester_id else None)
    if board is None:
        # SV chưa có hồ sơ / chưa có học kỳ hiện tại → phía Next nhận `null` (giống bản TS)
        raise ApiError(404, "Chưa có dữ liệu đăng ký học phần.", "NOT_FOUND")
    return ok(board)


@router.post("/enrollments")
async def register(body: SectionInput, user: StudentDep, db: DbDep, now: NowDep) -> dict[str, Any]:
    return await enrollment_service.register_class(db, user, body.classSectionId, now)


@router.delete("/enrollments/{class_section_id}")
async def cancel(class_section_id: str, user: StudentDep, db: DbDep, now: NowDep) -> dict[str, Any]:
    return await enrollment_service.cancel_enrollment(db, user, class_section_id, now)


@router.post("/waitlist")
async def join_waitlist(body: SectionInput, user: StudentDep, db: DbDep, now: NowDep) -> dict[str, Any]:
    return await enrollment_service.join_waitlist(db, user, body.classSectionId, now)


@router.delete("/waitlist/{class_section_id}")
async def leave_waitlist(class_section_id: str, user: StudentDep, db: DbDep) -> dict[str, Any]:
    return await enrollment_service.leave_waitlist(db, user, class_section_id)
