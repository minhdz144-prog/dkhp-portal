"""DANH MỤC KHOA – NGÀNH + DANH SÁCH CTĐT (PĐT) — bản Python của `catalog-admin.service.ts`.
T6.04 gói D: phần ĐỌC; T6.05 gói A: sửa ngành.
"""

import asyncio
import logging
from typing import Any

from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.database import AsyncDatabase
from pymongo.errors import PyMongoError

from app.core.db import Doc, with_transaction
from app.core.result import err, ok
from app.domain.vi_collation import vi_key
from app.schemas.admin import MajorUpdateInput
from app.schemas.auth import CurrentUser
from app.schemas.common import regex_ci, to_object_id
from app.services.admin_common import audit, timestamp

logger = logging.getLogger("lo_trinh")


async def get_catalog(db: AsyncDatabase[Doc], q: str) -> dict[str, Any]:
    major_filter: Doc = {"$or": [{"code": regex_ci(q)}, {"name": regex_ci(q)}]} if q else {}

    async def student_counts() -> list[Doc]:
        return await (await db["students"].aggregate([{"$group": {"_id": "$majorId", "n": {"$sum": 1}}}])).to_list()

    faculties, majors, counts, curriculum_majors = await asyncio.gather(
        db["faculties"].find().sort([("type", 1), ("name", 1)]).to_list(),
        db["majors"].find(major_filter).sort("name", 1).to_list(),
        student_counts(),
        db["curriculums"].distinct("majorId"),
    )
    faculty_by = {str(f["_id"]): f["name"] for f in faculties}
    students_by = {str(s["_id"]): s["n"] for s in counts}
    with_curriculum = {str(m) for m in curriculum_majors}
    all_majors = await db["majors"].find({}, {"facultyId": 1}).to_list()
    return {
        "faculties": [
            {
                "id": str(f["_id"]),
                "name": f["name"],
                "type": f["type"],
                "website": f.get("website"),
                "majorCount": sum(1 for m in all_majors if m.get("facultyId") == f["_id"]),
            }
            for f in faculties
        ],
        "majors": [
            {
                "id": str(m["_id"]),
                "code": m["code"],
                "name": m["name"],
                "nameEn": m.get("nameEn") or "",
                "facultyId": str(m["facultyId"]) if m.get("facultyId") else None,
                "facultyName": faculty_by.get(str(m["facultyId"])) if m.get("facultyId") else None,
                "studentCount": students_by.get(str(m["_id"]), 0),
                "hasCurriculum": str(m["_id"]) in with_curriculum,
            }
            for m in majors
        ],
    }


async def list_curricula(db: AsyncDatabase[Doc]) -> list[dict[str, Any]]:
    docs = await db["curriculums"].find().sort("cohort", -1).to_list()
    majors = await db["majors"].find({"_id": {"$in": [d["majorId"] for d in docs]}}, {"code": 1, "name": 1}).to_list()
    major_by = {str(m["_id"]): m for m in majors}
    rows = [
        {
            "id": str(d["_id"]),
            "majorCode": (major_by.get(str(d["majorId"])) or {}).get("code", "?"),
            "majorName": (major_by.get(str(d["majorId"])) or {}).get("name", ""),
            "cohort": d["cohort"],
            "totalCredits": d["totalCredits"],
            "semesters": len(d.get("semesters") or []),
            "courses": sum(len(s.get("courses") or []) for s in d.get("semesters") or []),
            "source": d.get("source") or "mo-phong",
            "officialUrl": d.get("officialUrl"),
        }
        for d in docs
    ]
    # Theo tên ngành (ICU "vi" như bản TS), rồi khóa mới nhất trước
    return sorted(rows, key=lambda r: (vi_key(r["majorName"]), -r["cohort"]))


# ---------------------------------------------------------------- T6.05 gói A: GHI


async def update_major(db: AsyncDatabase[Doc], major_id: str, data: MajorUpdateInput, actor: CurrentUser) -> Doc:
    """Sửa ngành (tên, tên tiếng Anh, khoa). Bản TS ghi 2 lệnh rời; bản Python gộp vào 1 transaction cùng AuditLog."""
    oid = to_object_id(major_id)
    if oid is None:
        return err("Ngành không tồn tại.", "NOT_FOUND")
    faculty = to_object_id(data.facultyId) if data.facultyId else None
    if faculty is not None and not await db["faculties"].find_one({"_id": faculty}, {"_id": 1}):
        return err("Khoa không tồn tại.", "INVALID_REFERENCE")

    async def tx(s: AsyncClientSession) -> bool:
        ts = timestamp()
        update = {"name": data.name, "nameEn": data.nameEn, "facultyId": faculty, "updatedAt": ts}
        before = await db["majors"].find_one_and_update({"_id": oid}, {"$set": update}, session=s)
        if before is None:
            return False
        meta = {"code": before["code"], "name": data.name}
        await db["auditlogs"].insert_one(audit(actor, "admin.update", "Major", oid, meta, ts), session=s)
        return True

    try:
        updated = await with_transaction(tx)
    except PyMongoError:
        logger.exception("[update_major]")
        return err("Không lưu được ngành. Vui lòng thử lại.")
    return ok({"id": str(oid)}) if updated else err("Ngành không tồn tại.", "NOT_FOUND")
