"""Nguyện vọng của sinh viên (Gđ 12) — `require_role("student")`; ghi (PUT/DELETE) chỉ nhận từ server Next
(`X-Internal-Key`).

GET kết quả / dữ liệu kiểm chứng: chưa ghi xong → 404 `NOT_FOUND` (phía Next `apiGetOrNull` → null; không lộ kết quả
sớm — RT1).
"""

from typing import Annotated, Any

from fastapi import APIRouter, Depends

from app.api.deps import DbDep, NowDep, require_role
from app.core.result import ApiError, ok
from app.schemas.auth import CurrentUser
from app.schemas.preference import PreferenceInput
from app.services import preference_service

router = APIRouter(prefix="/me", tags=["preferences"])

StudentDep = Annotated[CurrentUser, Depends(require_role("student"))]


def _or_404(res: dict[str, Any]) -> dict[str, Any]:
    if res.get("ok") is False:
        raise ApiError(404, str(res.get("error", "")), "NOT_FOUND")
    return res


@router.get("/preferences/current")
async def current(user: StudentDep, db: DbDep, now: NowDep) -> dict[str, Any]:
    # null = không có đợt nguyện vọng nào cho mình trong học kỳ hiện tại (trạng thái bình thường, không phải lỗi)
    return ok(await preference_service.get_current_state(db, user, now))


@router.put("/preferences/{period_id}")
async def save(period_id: str, body: PreferenceInput, user: StudentDep, db: DbDep, now: NowDep) -> dict[str, Any]:
    return await preference_service.save_preference(db, user, period_id, body, now)


@router.delete("/preferences/{period_id}")
async def withdraw(period_id: str, user: StudentDep, db: DbDep, now: NowDep) -> dict[str, Any]:
    return await preference_service.withdraw_preference(db, user, period_id, now)


@router.get("/preferences/{period_id}/result")
async def result(period_id: str, user: StudentDep, db: DbDep) -> dict[str, Any]:
    return _or_404(await preference_service.get_result(db, user, period_id))


@router.get("/preferences/{period_id}/verification")
async def verification(period_id: str, user: StudentDep, db: DbDep) -> dict[str, Any]:
    return _or_404(await preference_service.get_verification(db, user, period_id))
