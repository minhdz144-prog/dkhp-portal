"""Quản trị tin tức (Phase 4-D đọc, 5-C lưu/xóa) — chỉ admin."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query

from app.api.deps import DbDep, require_role
from app.core.result import ok
from app.schemas.admin import NewsInput
from app.schemas.auth import CurrentUser
from app.services import news_admin_service

router = APIRouter(prefix="/admin", tags=["admin-news"])

AdminDep = Annotated[CurrentUser, Depends(require_role("admin"))]
Q = Annotated[str, Query(max_length=100)]
Page = Annotated[int, Query(ge=1, le=10_000)]
PageSize = Annotated[int, Query(alias="pageSize", ge=1, le=200)]


@router.get("/news")
async def news(
    _user: AdminDep,
    db: DbDep,
    q: Q = "",
    category: Annotated[str | None, Query(max_length=64)] = None,
    page: Page = 1,
    page_size: PageSize = 20,
) -> dict[str, Any]:
    return ok(await news_admin_service.list_admin_news(db, q.strip(), category or None, page, page_size))


# ---------------------------------------------------------------- T6.05 gói C: GHI


@router.post("/news")
async def create_news(body: NewsInput, user: AdminDep, db: DbDep) -> dict[str, Any]:
    return await news_admin_service.save_news(db, None, body, user)


@router.put("/news/{news_id}")
async def update_news(news_id: str, body: NewsInput, user: AdminDep, db: DbDep) -> dict[str, Any]:
    return await news_admin_service.save_news(db, news_id, body, user)


@router.delete("/news/{news_id}")
async def delete_news(news_id: str, user: AdminDep, db: DbDep) -> dict[str, Any]:
    return await news_admin_service.delete_news(db, news_id, user)
