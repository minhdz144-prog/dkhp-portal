"""HỌC PHẦN (quản trị) — bản Python của `course.service.ts`. T6.04 gói D: phần ĐỌC; T6.05 gói A: phần GHI."""

import asyncio
import logging
from typing import Any

from bson import ObjectId
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.database import AsyncDatabase
from pymongo.errors import PyMongoError

from app.core.db import Doc, with_transaction
from app.core.result import err, ok
from app.domain.prerequisite_graph import find_prerequisite_cycle
from app.schemas.admin import CourseInput
from app.schemas.auth import CurrentUser
from app.schemas.common import paginated, regex_ci, to_object_id
from app.services.admin_common import audit, is_duplicate_key, js_num, timestamp

logger = logging.getLogger("lo_trinh")


async def list_courses(db: AsyncDatabase[Doc], q: str, page: int, page_size: int) -> dict[str, Any]:
    flt: Doc = {"$or": [{"code": regex_ci(q)}, {"name": regex_ci(q)}]} if q else {}
    projection = {"code": 1, "name": 1, "credits": 1, "facultyId": 1, "description": 1, "prerequisites": 1}
    total, docs = await asyncio.gather(
        db["courses"].count_documents(flt),
        db["courses"].find(flt, projection).sort("code", 1).skip((page - 1) * page_size).limit(page_size).to_list(),
    )
    # Mã học phần tiên quyết + tên khoa bằng 2 truy vấn gộp (tránh N+1)
    prereq_ids = [p["courseId"] for d in docs for p in d.get("prerequisites") or []]
    faculty_ids = [d["facultyId"] for d in docs if d.get("facultyId")]
    prereq_docs, faculties = await asyncio.gather(
        db["courses"].find({"_id": {"$in": prereq_ids}}, {"code": 1}).to_list(),
        db["faculties"].find({"_id": {"$in": faculty_ids}}, {"name": 1}).to_list(),
    )
    code_by = {str(c["_id"]): c["code"] for c in prereq_docs}
    faculty_by = {str(f["_id"]): f["name"] for f in faculties}
    items = [
        {
            "id": str(d["_id"]),
            "code": d["code"],
            "name": d["name"],
            "credits": d["credits"],
            "facultyId": str(d["facultyId"]) if d.get("facultyId") else None,
            "facultyName": faculty_by.get(str(d["facultyId"])) if d.get("facultyId") else None,
            "description": d.get("description") or "",
            "prerequisites": [
                {
                    "courseId": str(p["courseId"]),
                    "code": code_by.get(str(p["courseId"]), "?"),
                    "minScore": p.get("minScore") if p.get("minScore") is not None else 4,
                }
                for p in d.get("prerequisites") or []
            ],
        }
        for d in docs
    ]
    return paginated(items, total, page, page_size)


async def list_course_options(db: AsyncDatabase[Doc]) -> list[dict[str, str]]:
    """Danh sách rút gọn cho ô chọn (học phần tiên quyết, mở lớp…)."""
    docs = await db["courses"].find({"isActive": True}, {"code": 1, "name": 1}).sort("code", 1).to_list()
    return [{"id": str(d["_id"]), "code": d["code"], "name": d["name"]} for d in docs]


async def list_faculty_options(db: AsyncDatabase[Doc]) -> list[dict[str, str]]:
    docs = await db["faculties"].find({"type": "khoa"}, {"name": 1}).sort("name", 1).to_list()
    return [{"id": str(d["_id"]), "name": d["name"]} for d in docs]


# ---------------------------------------------------------------- T6.05 gói A: GHI

NOT_FOUND = "Học phần không tồn tại hoặc đã bị xóa."


async def _validate_prerequisites(db: AsyncDatabase[Doc], course_id: str, data: CourseInput) -> str | None:
    """Học phần tiên quyết phải tồn tại và KHÔNG tạo vòng (vòng = không SV nào đăng ký được các học phần đó)."""
    ids = [str(ObjectId(p.courseId)) for p in data.prerequisites]
    if not ids:
        return None
    existing = await db["courses"].count_documents({"_id": {"$in": [ObjectId(i) for i in ids]}})
    if existing != len(ids):
        return "Có học phần tiên quyết không tồn tại. Vui lòng tải lại trang."
    every = await db["courses"].find({}, {"code": 1, "prerequisites.courseId": 1}).to_list()
    graph = {str(c["_id"]): [str(p["courseId"]) for p in c.get("prerequisites") or []] for c in every}
    cycle = find_prerequisite_cycle(graph, course_id, ids)
    if cycle is None:
        return None
    code_by = {str(c["_id"]): c["code"] for c in every}
    path = " → ".join(code_by.get(i, data.code) for i in cycle)
    return (
        f"Không thể lưu vì tạo vòng lặp tiên quyết: {path}. Sinh viên sẽ không bao giờ đăng ký được các học phần này."
    )


def _course_doc(data: CourseInput) -> Doc:
    return {
        "code": data.code,
        "name": data.name,
        "credits": data.credits,
        "facultyId": ObjectId(data.facultyId) if data.facultyId else None,
        "description": data.description,
        "prerequisites": [
            {"courseId": ObjectId(p.courseId), "minScore": js_num(p.minScore)} for p in data.prerequisites
        ],
    }


async def create_course(db: AsyncDatabase[Doc], data: CourseInput, actor: CurrentUser) -> Doc:
    new_id = ObjectId()
    problem = await _validate_prerequisites(db, str(new_id), data)
    if problem:
        return err(problem, "PREREQUISITE_INVALID")

    async def tx(s: AsyncClientSession) -> None:
        ts = timestamp()
        doc = {"_id": new_id, **_course_doc(data), "isActive": True, "createdAt": ts, "updatedAt": ts}
        await db["courses"].insert_one(doc, session=s)
        await db["auditlogs"].insert_one(
            audit(actor, "admin.create", "Course", new_id, {"code": data.code}, ts), session=s
        )

    try:
        await with_transaction(tx)
    except PyMongoError as e:
        if is_duplicate_key(e):
            return err(f"Mã học phần {data.code} đã tồn tại.", "DUPLICATE")
        logger.exception("[create_course]")
        return err("Không lưu được học phần. Vui lòng thử lại.")
    return ok({"id": str(new_id)})


async def update_course(db: AsyncDatabase[Doc], course_id: str, data: CourseInput, actor: CurrentUser) -> Doc:
    oid = to_object_id(course_id)
    if oid is None:
        return err("Học phần không tồn tại.", "NOT_FOUND")
    problem = await _validate_prerequisites(db, str(oid), data)
    if problem:
        return err(problem, "PREREQUISITE_INVALID")

    async def tx(s: AsyncClientSession) -> bool:
        before = await db["courses"].find_one({"_id": oid}, {"code": 1, "name": 1, "credits": 1}, session=s)
        if before is None:
            return False
        ts = timestamp()
        await db["courses"].update_one({"_id": oid}, {"$set": {**_course_doc(data), "updatedAt": ts}}, session=s)
        after = {"code": data.code, "name": data.name, "credits": data.credits}
        meta = {"before": before, "after": after}
        await db["auditlogs"].insert_one(audit(actor, "admin.update", "Course", oid, meta, ts), session=s)
        return True

    try:
        updated = await with_transaction(tx)
    except PyMongoError as e:
        if is_duplicate_key(e):
            return err(f"Mã học phần {data.code} đã tồn tại.", "DUPLICATE")
        logger.exception("[update_course]")
        return err("Không lưu được học phần. Vui lòng thử lại.")
    return ok({"id": str(oid)}) if updated else err(NOT_FOUND, "NOT_FOUND")


async def delete_course(db: AsyncDatabase[Doc], course_id: str, actor: CurrentUser) -> Doc:
    oid = to_object_id(course_id)
    if oid is None:
        return err("Học phần không tồn tại.", "NOT_FOUND")
    # Không xóa học phần đang được tham chiếu — tránh dữ liệu "mồ côi"
    has_classes, is_prerequisite, in_curriculum = await asyncio.gather(
        db["classsections"].find_one({"courseId": oid}, {"_id": 1}),
        db["courses"].find_one({"prerequisites.courseId": oid}, {"_id": 1}),
        db["curriculums"].find_one({"semesters.courses.courseId": oid}, {"_id": 1}),
    )
    if has_classes:
        return err("Không thể xóa: học phần đã có lớp học phần được mở.", "IN_USE")
    if is_prerequisite:
        return err("Không thể xóa: học phần đang là tiên quyết của học phần khác.", "IN_USE")
    if in_curriculum:
        return err("Không thể xóa: học phần đang nằm trong chương trình đào tạo.", "IN_USE")

    async def tx(s: AsyncClientSession) -> bool:
        doc = await db["courses"].find_one_and_delete({"_id": oid}, session=s)
        if doc is None:
            return False
        meta = {"code": doc["code"], "name": doc["name"]}
        await db["auditlogs"].insert_one(audit(actor, "admin.delete", "Course", oid, meta), session=s)
        return True

    try:
        deleted = await with_transaction(tx)
    except PyMongoError:
        logger.exception("[delete_course]")
        return err("Không xóa được học phần. Vui lòng thử lại.")
    return ok({"id": str(oid)}) if deleted else err(NOT_FOUND, "NOT_FOUND")
