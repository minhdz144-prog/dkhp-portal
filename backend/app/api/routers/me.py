"""Dữ liệu của người đang đăng nhập: TKB, bảng điểm, tiến độ CTĐT, hồ sơ, thông báo (Phase 4-B).

Mọi dữ liệu lấy theo người dùng của PHIÊN (không nhận id từ URL) → không có IDOR. `null` (không có dữ liệu) → 404
`NOT_FOUND` → facade Next (`apiGetOrNull`) trả null như bản TS.
"""

from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from pymongo.asynchronous.database import AsyncDatabase

from app.api.deps import active_user, get_db, get_now, require_role
from app.core.db import Doc
from app.core.result import ApiError, ok
from app.schemas.auth import CurrentUser
from app.services import (
    export_service,
    notification_service,
    profile_service,
    timetable_service,
    transcript_service,
    tuition_service,
)

router = APIRouter(prefix="/me", tags=["me"])

DbDep = Annotated[AsyncDatabase[Doc], Depends(get_db)]
NowDep = Annotated[datetime, Depends(get_now)]
StudentDep = Annotated[CurrentUser, Depends(require_role("student"))]
UserDep = Annotated[CurrentUser, Depends(active_user)]


def _or_404(data: Any, message: str) -> dict[str, Any]:
    if data is None:
        raise ApiError(404, message, "NOT_FOUND")
    return ok(data)


@router.get("/timetable")
async def timetable(user: StudentDep, db: DbDep, now: NowDep) -> dict[str, Any]:
    return _or_404(await timetable_service.get_student_timetable(db, user, now), "Chưa có học kỳ hiện tại.")


@router.get("/transcript")
async def transcript(user: StudentDep, db: DbDep) -> dict[str, Any]:
    return _or_404(await transcript_service.get_transcript(db, user), "Không tìm thấy hồ sơ sinh viên.")


@router.get("/curriculum-progress")
async def curriculum_progress(user: StudentDep, db: DbDep) -> dict[str, Any]:
    return _or_404(await transcript_service.get_curriculum_progress(db, user), "Chưa có chương trình đào tạo.")


@router.get("/tuition")
async def tuition(
    user: StudentDep,
    db: DbDep,
    now: NowDep,
    semester_id: Annotated[str | None, Query(alias="semesterId", max_length=64)] = None,
) -> dict[str, Any]:
    """Phiếu báo học phí (Gđ 14) — theo PHIÊN: không có tham số mã SV nào → không IDOR."""
    return _or_404(await tuition_service.get_my_tuition(db, user, semester_id, now), "Học kỳ không tồn tại.")


@router.post("/export")
async def export_my_data(user: StudentDep, db: DbDep, now: NowDep) -> dict[str, Any]:
    """Tải dữ liệu của tôi (T11.02) — POST vì có đếm lượt + nhật ký (GET không bao giờ ghi)."""
    return await export_service.export_my_data(db, user, now)


@router.get("/profile")
async def profile(user: UserDep, db: DbDep) -> dict[str, Any]:
    return ok(await profile_service.get_my_profile(db, user))


@router.get("/notifications")
async def notifications(user: UserDep, db: DbDep, limit: Annotated[int, Query(ge=1, le=100)] = 20) -> dict[str, Any]:
    return ok(await notification_service.list_my_notifications(db, user["id"], limit))


class MarkReadInput(BaseModel):
    ids: list[str] | None = Field(default=None, max_length=200)


@router.post("/notifications/read")
async def mark_read(body: MarkReadInput, user: UserDep, db: DbDep, now: NowDep) -> dict[str, Any]:
    return await notification_service.mark_notifications_read(db, user["id"], body.ids, now)
