"""Đợt nguyện vọng + lần phân bổ (Gđ 12) — chỉ admin. Chạy thử / kiểm toán là POST có ngân sách 12 s (GET của Next
hết giờ sau 20 s; GET không bao giờ ghi). Ghi kết quả theo LÔ: mỗi lệnh ≤ 12 s rồi trả tiến độ — trình duyệt gọi tiếp.
"""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query

from app.api.deps import DbDep, NowDep, require_role
from app.core.result import ApiError, ok
from app.schemas.auth import CurrentUser
from app.schemas.preference import DryRunInput, PreferencePeriodInput
from app.services import allocation_service, preference_period_service

router = APIRouter(prefix="/admin", tags=["admin-preferences"])

AdminDep = Annotated[CurrentUser, Depends(require_role("admin"))]
Page = Annotated[int, Query(ge=1, le=10_000)]
PageSize = Annotated[int, Query(alias="pageSize", ge=1, le=200)]


def _or_404(res: dict[str, Any]) -> dict[str, Any]:
    if res.get("ok") is False:
        raise ApiError(404, str(res.get("error", "")), "NOT_FOUND")
    return res


@router.get("/preference-periods")
async def list_periods(_user: AdminDep, db: DbDep, now: NowDep) -> dict[str, Any]:
    return ok(await preference_period_service.list_periods(db, now))


@router.post("/preference-periods")
async def create_period(body: PreferencePeriodInput, user: AdminDep, db: DbDep, now: NowDep) -> dict[str, Any]:
    return await preference_period_service.save_period(db, None, body, user, now)


@router.get("/preference-periods/{period_id}")
async def period_detail(period_id: str, _user: AdminDep, db: DbDep, now: NowDep) -> dict[str, Any]:
    return _or_404(await preference_period_service.get_period_detail(db, period_id, now))


@router.put("/preference-periods/{period_id}")
async def update_period(
    period_id: str, body: PreferencePeriodInput, user: AdminDep, db: DbDep, now: NowDep
) -> dict[str, Any]:
    return await preference_period_service.save_period(db, period_id, body, user, now)


@router.delete("/preference-periods/{period_id}")
async def delete_period(period_id: str, user: AdminDep, db: DbDep, now: NowDep) -> dict[str, Any]:
    return await preference_period_service.delete_period(db, period_id, user, now)


@router.post("/preference-periods/{period_id}/dry-run")
async def dry_run(period_id: str, body: DryRunInput, _user: AdminDep, db: DbDep, now: NowDep) -> dict[str, Any]:
    return await allocation_service.dry_run(db, period_id, body.runs, now)


@router.post("/preference-periods/{period_id}/freeze")
async def freeze(period_id: str, user: AdminDep, db: DbDep, now: NowDep) -> dict[str, Any]:
    return await allocation_service.freeze(db, period_id, user, now)


@router.post("/allocation-runs/{run_id}/compute")
async def compute(run_id: str, user: AdminDep, db: DbDep, now: NowDep) -> dict[str, Any]:
    return await allocation_service.compute(db, run_id, user, now)


@router.post("/allocation-runs/{run_id}/apply")
async def apply(run_id: str, user: AdminDep, db: DbDep, now: NowDep) -> dict[str, Any]:
    return await allocation_service.apply_chunk(db, run_id, user, now)


@router.post("/allocation-runs/{run_id}/stop")
async def stop(run_id: str, user: AdminDep, db: DbDep, now: NowDep) -> dict[str, Any]:
    return await allocation_service.stop(db, run_id, user, now)


@router.post("/allocation-runs/{run_id}/audit")
async def audit(run_id: str, _user: AdminDep, db: DbDep) -> dict[str, Any]:
    return await allocation_service.audit_run(db, run_id)


@router.get("/allocation-runs/{run_id}/results")
async def results(
    run_id: str,
    _user: AdminDep,
    db: DbDep,
    page: Page = 1,
    page_size: PageSize = 50,
    q: Annotated[str, Query(max_length=20)] = "",
    outcome: Annotated[str, Query(pattern="^(|failed|none)$")] = "",
) -> dict[str, Any]:
    return _or_404(await allocation_service.list_results(db, run_id, page, page_size, q, outcome))
