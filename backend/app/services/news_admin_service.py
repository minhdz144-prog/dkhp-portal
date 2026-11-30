"""TIN TỨC (quản trị) — bản Python của `news-admin.service.ts`. T6.04 gói D: phần ĐỌC; T6.05 gói C: lưu/xóa tin."""

import asyncio
import logging
import re
from typing import Any

from bson import ObjectId
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.database import AsyncDatabase
from pymongo.errors import PyMongoError

from app.core.db import Doc, with_transaction
from app.core.result import err, ok
from app.domain.js import WS, js_slice
from app.domain.text import html_to_plain_text, plain_text_to_html, slugify
from app.schemas.admin import NewsInput
from app.schemas.auth import CurrentUser
from app.schemas.common import iso_js, paginated, regex_ci, to_object_id
from app.services.admin_common import audit, timestamp

logger = logging.getLogger("lo_trinh")


async def list_admin_news(
    db: AsyncDatabase[Doc], q: str, category: str | None, page: int, page_size: int
) -> dict[str, Any]:
    flt: Doc = {}
    if q:
        flt["title"] = regex_ci(q)
    if category:
        flt["category"] = category
    total, docs = await asyncio.gather(
        db["news"].count_documents(flt),
        db["news"].find(flt).sort("publishedAt", -1).skip((page - 1) * page_size).limit(page_size).to_list(),
    )
    items = [
        {
            "id": str(n["_id"]),
            "slug": n["slug"],
            "title": n["title"],
            "tag": n.get("tag"),
            "category": n["category"],
            "excerpt": n.get("excerpt") or "",
            "publishedAt": iso_js(n["publishedAt"]),
            "isPublished": n.get("isPublished") is not False,
            "isCrawled": bool(n.get("sourceUrl")),
            # văn bản để sửa — chỉ tin do hệ thống tạo (tin thu thập từ trường không sửa nội dung)
            "content": "" if n.get("sourceUrl") else html_to_plain_text(n.get("contentHtml") or ""),
        }
        for n in docs
    ]
    return paginated(items, total, page, page_size)


# ---------------------------------------------------------------- T6.05 gói C: GHI

NEWS_NOT_FOUND = "Tin không tồn tại hoặc đã bị xóa."
SOURCE_NAME = "Phòng Đào tạo (Ntt.site)"
_TRAILING_DASH = re.compile(r"-+$")
_JS_SPACES = re.compile(rf"[{WS}]+")


def make_slug(title: str) -> str:
    """Slug duy nhất từ tiêu đề: "thong-bao-dang-ky-hoc-phan-hk2-a1b2c3" (6 ký tự cuối của 1 ObjectId mới)."""
    return f"{_TRAILING_DASH.sub('', slugify(title)[:80])}-{str(ObjectId())[-6:]}"


async def save_news(db: AsyncDatabase[Doc], news_id: str | None, data: NewsInput, actor: CurrentUser) -> Doc:
    """Hai loại tin: THU THẬP từ trường (có `sourceUrl`) → chỉ sửa tiêu đề/chuyên mục/tóm tắt/ẩn-hiện, GIỮ nội dung gốc;
    tin HỆ THỐNG tạo → văn bản thường qua `plain_text_to_html` (escape trước — an toàn XSS theo cách xây dựng)."""
    target = None if news_id is None else to_object_id(news_id)
    if news_id is not None and target is None:
        return err("Tin không tồn tại.", "NOT_FOUND")
    meta = {"title": data.title, "tag": data.tag or None, "category": data.category, "isPublished": data.isPublished}

    async def tx(s: AsyncClientSession) -> Doc | str:
        ts = timestamp()
        if target is not None:
            before = await db["news"].find_one({"_id": target}, session=s)
            if before is None:
                return "NOT_FOUND"
            crawled = bool(before.get("sourceUrl"))
            html = before.get("contentHtml") if crawled else plain_text_to_html(data.content)
            excerpt = data.excerpt or (
                before.get("excerpt") if crawled else js_slice(html_to_plain_text(html or ""), 200)
            )
            update = {**meta, "excerpt": excerpt, "contentHtml": html, "updatedAt": ts}
            await db["news"].update_one({"_id": target}, {"$set": update}, session=s)
            await db["auditlogs"].insert_one(
                audit(actor, "admin.update", "News", target, {"name": data.title}, ts), session=s
            )
            return {"id": str(target), "slug": before["slug"]}
        if not data.content:
            return "EMPTY"
        doc: Doc = {
            **meta,
            "slug": make_slug(data.title),
            "excerpt": data.excerpt or js_slice(_JS_SPACES.sub(" ", data.content), 200),
            "contentHtml": plain_text_to_html(data.content),
            "publishedAt": ts,
            "views": 0,
            "thumbnail": None,
            "attachments": [],
            "sourceUrl": None,
            "sourceName": SOURCE_NAME,
            "createdAt": ts,
            "updatedAt": ts,
        }
        new_id = (await db["news"].insert_one(doc, session=s)).inserted_id
        await db["auditlogs"].insert_one(
            audit(actor, "admin.create", "News", new_id, {"name": data.title}, ts), session=s
        )
        return {"id": str(new_id), "slug": doc["slug"]}

    try:
        outcome = await with_transaction(tx)
    except PyMongoError:
        logger.exception("[save_news]")
        return err("Không lưu được tin. Vui lòng thử lại.")
    if outcome == "NOT_FOUND":
        return err(NEWS_NOT_FOUND, "NOT_FOUND")
    if outcome == "EMPTY":
        return err("Vui lòng nhập nội dung tin.", "VALIDATION")
    return ok(outcome)


async def delete_news(db: AsyncDatabase[Doc], news_id: str, actor: CurrentUser) -> Doc:
    oid = to_object_id(news_id)
    if oid is None:
        return err("Tin không tồn tại.", "NOT_FOUND")

    async def tx(s: AsyncClientSession) -> bool:
        doc = await db["news"].find_one_and_delete({"_id": oid}, session=s)
        if doc is None:
            return False
        await db["auditlogs"].insert_one(audit(actor, "admin.delete", "News", oid, {"name": doc["title"]}), session=s)
        return True

    try:
        deleted = await with_transaction(tx)
    except PyMongoError:
        logger.exception("[delete_news]")
        return err("Không xóa được tin. Vui lòng thử lại.")
    return ok({"id": str(oid)}) if deleted else err(NEWS_NOT_FOUND, "NOT_FOUND")
