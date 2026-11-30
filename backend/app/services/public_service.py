"""DỮ LIỆU CỔNG CÔNG KHAI (T3.03) — bản Python của `src/server/services/public.service.ts` (T6.04 gói A).

Không cần đăng nhập. Cache vẫn nằm ở phía Next: facade TS giữ `'use cache'` + `cacheLife` + `cacheTag("news"|"catalog")`
và gọi các endpoint `/public/*` KHÔNG kèm cookie (R7) → trang công khai không truy vấn backend mỗi lượt xem;
PĐT sửa tin/danh mục → `updateTag` làm mới như cũ.
"""

import asyncio
import json
import math
from pathlib import Path
from typing import Any

from pymongo.asynchronous.database import AsyncDatabase

from app.core.db import Doc
from app.domain.constants import NEWS_CATEGORY_SLUGS
from app.domain.js import js_escape_regex
from app.schemas.common import iso_js

NEWS_PAGE_SIZE = 12
# Bản sao của `data/ntt/programs.json` NẰM TRONG backend: bản deploy chỉ có thư mục `backend/` (Root Directory) →
# không đọc được gốc repo. Crawl lại thì chép đè; `tests/test_runtime_files.py` canh 2 tệp khớp nhau.
DATA_DIR = Path(__file__).resolve().parents[1] / "data"


def _item(n: Doc) -> dict[str, Any]:
    return {
        "slug": n["slug"],
        "title": n["title"],
        "tag": n.get("tag"),
        "category": n["category"],
        "publishedAt": iso_js(n["publishedAt"]),
        "excerpt": n.get("excerpt") or "",
        "thumbnail": n.get("thumbnail"),
        "views": n.get("views") or 0,
    }


_NO_CONTENT = {"contentHtml": 0}


async def list_news(db: AsyncDatabase[Doc], category: str | None, q: str, page: int) -> dict[str, Any]:
    flt: Doc = {"isPublished": True}
    if category and category in NEWS_CATEGORY_SLUGS:
        flt["category"] = category
    if q:
        flt["title"] = {"$regex": js_escape_regex(q), "$options": "i"}
    total, docs = await asyncio.gather(
        db["news"].count_documents(flt),
        db["news"]
        .find(flt, _NO_CONTENT)
        .sort("publishedAt", -1)
        .skip((page - 1) * NEWS_PAGE_SIZE)
        .limit(NEWS_PAGE_SIZE)
        .to_list(),
    )
    return {
        "items": [_item(n) for n in docs],
        "total": total,
        "page": page,
        "pageCount": max(1, math.ceil(total / NEWS_PAGE_SIZE)),
    }


async def get_news_by_slug(db: AsyncDatabase[Doc], slug: str) -> dict[str, Any] | None:
    n = await db["news"].find_one({"slug": slug, "isPublished": True})
    if n is None:
        return None  # tin chưa xuất bản cũng KHÔNG lộ
    attachments = [
        {"name": a.get("name") or "Tệp đính kèm", "url": a.get("url") or ""} for a in n.get("attachments") or []
    ]
    return {
        **_item(n),
        "contentHtml": n.get("contentHtml") or "",
        "attachments": [a for a in attachments if a["url"]],
        "sourceUrl": n.get("sourceUrl"),
        "sourceName": n.get("sourceName"),
    }


async def related_news(db: AsyncDatabase[Doc], category: str, except_slug: str) -> list[dict[str, Any]]:
    """Tin liên quan cùng chuyên mục (trừ chính bài)."""
    docs = (
        await db["news"]
        .find({"category": category, "slug": {"$ne": except_slug}, "isPublished": True}, _NO_CONTENT)
        .sort("publishedAt", -1)
        .limit(4)
        .to_list()
    )
    return [_item(n) for n in docs]


async def latest_news_by_category(db: AsyncDatabase[Doc], per_category: int = 4) -> dict[str, Any]:
    """Tin mới nhất của TỪNG chuyên mục + 10 tin mới nhất (trang chủ kiểu báo, T5.02)."""
    docs = await db["news"].find({"isPublished": True}, _NO_CONTENT).sort("publishedAt", -1).to_list()
    by_category: dict[str, list[dict[str, Any]]] = {}
    for n in docs:
        lst = by_category.setdefault(n["category"], [])
        if len(lst) < per_category:
            lst.append(_item(n))
    return {"byCategory": by_category, "latest": [_item(n) for n in docs[:10]]}


async def current_registration_periods(db: AsyncDatabase[Doc]) -> dict[str, Any]:
    """Các đợt đăng ký của học kỳ hiện tại — CHỈ ngày giờ (trạng thái tính ở client theo giờ hiện tại)."""
    semester = await db["semesters"].find_one({"isCurrent": True}, {"name": 1})
    if semester is None:
        return {"semesterName": None, "periods": []}
    periods = await db["registrationperiods"].find({"semesterId": semester["_id"]}).sort("openAt", 1).to_list()
    return {
        "semesterName": semester["name"],
        "periods": [
            {
                "id": str(p["_id"]),
                "name": p["name"],
                "openAt": iso_js(p["openAt"]),
                "cancelDeadline": iso_js(p["cancelDeadline"]) if p.get("cancelDeadline") else None,
                "closeAt": iso_js(p["closeAt"]),
                "cohorts": list(p.get("targetCohorts") or []),
            }
            for p in periods
        ],
    }


def _programs_json() -> list[dict[str, Any]]:
    return json.loads((DATA_DIR / "programs.json").read_text(encoding="utf-8"))["programs"]


async def list_programs(db: AsyncDatabase[Doc]) -> list[dict[str, Any]]:
    """Danh mục ngành (bảng của trường, `data/ntt/programs.json`) + đánh dấu ngành có CTĐT chi tiết trong hệ thống."""
    major_ids = await db["curriculums"].distinct("majorId")
    majors = await db["majors"].find({"_id": {"$in": major_ids}}, {"code": 1}).to_list()
    with_curriculum = {m["code"] for m in majors}
    return [{**p, "hasCurriculum": p["code"] in with_curriculum} for p in _programs_json()]


async def get_public_curriculum(db: AsyncDatabase[Doc], major_code: str) -> dict[str, Any] | None:
    """CTĐT dạng cây của 1 ngành (khóa mới nhất có trong hệ thống)."""
    major = await db["majors"].find_one({"code": major_code})
    if major is None:
        return None
    curriculum = await db["curriculums"].find_one({"majorId": major["_id"]}, sort=[("cohort", -1)])
    if curriculum is None:
        return None
    sems: list[Doc] = curriculum.get("semesters") or []
    course_ids = [c["courseId"] for s in sems for c in s.get("courses") or []]
    courses = (
        await db["courses"]
        .find({"_id": {"$in": course_ids}}, {"code": 1, "name": 1, "credits": 1, "prerequisites": 1})
        .to_list()
    )
    by_id = {str(c["_id"]): c for c in courses}

    def semester_view(s: Doc) -> dict[str, Any]:
        lst: list[dict[str, Any]] = []
        for c in s.get("courses") or []:
            course = by_id.get(str(c["courseId"])) or {}
            lst.append(
                {
                    "code": course.get("code", "?"),
                    "name": course.get("name", ""),
                    "credits": course.get("credits", 0),
                    "type": c.get("type") or "bat-buoc",
                    "prerequisites": [
                        (by_id.get(str(p["courseId"])) or {}).get("code", "?")
                        for p in course.get("prerequisites") or []
                    ],
                }
            )
        return {"index": s["index"], "credits": sum(c["credits"] for c in lst), "courses": lst}

    return {
        "majorCode": major["code"],
        "majorName": major["name"],
        "cohort": curriculum["cohort"],
        "totalCredits": curriculum["totalCredits"],
        "source": curriculum.get("source") or "mo-phong",
        "officialUrl": curriculum.get("officialUrl"),
        "semesters": [semester_view(s) for s in sorted(sems, key=lambda s: s["index"])],
    }


async def list_faculties(db: AsyncDatabase[Doc]) -> list[dict[str, Any]]:
    faculties, majors = await asyncio.gather(
        db["faculties"].find().sort("name", 1).to_list(),
        db["majors"].find({"facultyId": {"$ne": None}}, {"code": 1, "name": 1, "facultyId": 1}).to_list(),
    )
    return [
        {
            "slug": f["slug"],
            "name": f["name"],
            "type": f["type"],
            "website": f.get("website"),
            "majors": [{"code": m["code"], "name": m["name"]} for m in majors if m.get("facultyId") == f["_id"]],
        }
        for f in faculties
    ]
