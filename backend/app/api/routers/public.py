"""Cổng công khai: tin tức, CTĐT, khoa, đợt đăng ký — KHÔNG cần đăng nhập (Phase 4-A).

Chỉ GET, không đọc cookie. Facade Next (`public.service.ts`) cache kết quả bằng `'use cache'` + tag.
"""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query
from pymongo.asynchronous.database import AsyncDatabase

from app.api.deps import get_db
from app.core.db import Doc
from app.core.result import ApiError, ok
from app.services import public_service as svc

router = APIRouter(prefix="/public", tags=["public"])

DbDep = Annotated[AsyncDatabase[Doc], Depends(get_db)]


@router.get("/news")
async def list_news(
    db: DbDep,
    category: Annotated[str | None, Query(max_length=64)] = None,
    q: Annotated[str, Query(max_length=200)] = "",
    page: Annotated[int, Query(ge=1, le=10_000)] = 1,
) -> dict[str, Any]:
    return ok(await svc.list_news(db, category, q, page))


@router.get("/news-latest")
async def latest_news(
    db: DbDep, per_category: Annotated[int, Query(alias="perCategory", ge=1, le=20)] = 4
) -> dict[str, Any]:
    return ok(await svc.latest_news_by_category(db, per_category))


@router.get("/news-related")
async def related_news(
    db: DbDep,
    category: Annotated[str, Query(max_length=64)],
    except_slug: Annotated[str, Query(alias="except", max_length=300)] = "",
) -> dict[str, Any]:
    return ok(await svc.related_news(db, category, except_slug))


@router.get("/news/{slug}")
async def news_detail(slug: str, db: DbDep) -> dict[str, Any]:
    news = await svc.get_news_by_slug(db, slug)
    if news is None:
        raise ApiError(404, "Không tìm thấy thông báo.", "NOT_FOUND")
    return ok(news)


@router.get("/registration-periods")
async def registration_periods(db: DbDep) -> dict[str, Any]:
    return ok(await svc.current_registration_periods(db))


@router.get("/programs")
async def programs(db: DbDep) -> dict[str, Any]:
    return ok(await svc.list_programs(db))


@router.get("/curricula/{major_code}")
async def curriculum(major_code: str, db: DbDep) -> dict[str, Any]:
    data = await svc.get_public_curriculum(db, major_code)
    if data is None:
        raise ApiError(404, "Không tìm thấy chương trình đào tạo.", "NOT_FOUND")
    return ok(data)


@router.get("/faculties")
async def faculties(db: DbDep) -> dict[str, Any]:
    return ok(await svc.list_faculties(db))
