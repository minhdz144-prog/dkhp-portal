"""ĐIỂM CỦA GIẢNG VIÊN (T3.01) — bản Python của `src/server/services/grade.service.ts`. T6.04 gói C: phần ĐỌC
(lớp được phân công, danh sách lớp + điểm); T6.05 gói D: GHI (lưu điểm, khóa điểm → thông báo `grade.published`).

⚠ Phân quyền THEO ĐỐI TƯỢNG: vai trò "lecturer" là chưa đủ — chỉ xem lớp có `lecturerId` của chính mình. Lớp người khác
trả None NHƯ KHÔNG TỒN TẠI (không phân biệt "không có" và "không phải của bạn" → không dò được id; chống IDOR).
"""

import asyncio
import logging
from datetime import datetime
from typing import Any

from bson import ObjectId
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.database import AsyncDatabase
from pymongo.errors import PyMongoError

from app.core.db import Doc, with_transaction
from app.core.result import err, ok
from app.domain.grading import DEFAULT_WEIGHTS, ScoreParts, compute_final_score, to_letter_grade
from app.domain.vi_collation import roster_sort_key
from app.schemas.admin import GradeSheetInput
from app.schemas.auth import CurrentUser
from app.schemas.common import to_object_id
from app.services.admin_common import audit, js_num, timestamp
from app.services.notification_service import notify

logger = logging.getLogger("lo_trinh")


async def find_lecturer(db: AsyncDatabase[Doc], actor: CurrentUser) -> Doc | None:
    user_id = to_object_id(actor["id"])
    if actor["role"] != "lecturer" or user_id is None:
        return None
    return await db["lecturers"].find_one({"userId": user_id}, {"_id": 1})


async def find_owned_section(db: AsyncDatabase[Doc], lecturer_id: ObjectId, section_id: str) -> Doc | None:
    oid = to_object_id(section_id)
    if oid is None:
        return None
    return await db["classsections"].find_one({"_id": oid, "lecturerId": lecturer_id})


async def list_lecturer_sections(db: AsyncDatabase[Doc], actor: CurrentUser) -> dict[str, Any]:
    lecturer = await find_lecturer(db, actor)
    semester = await db["semesters"].find_one({"isCurrent": True}, {"code": 1})
    if lecturer is None or semester is None:
        return {"semesterCode": semester["code"] if semester else None, "items": []}
    sections = (
        await db["classsections"]
        .find({"lecturerId": lecturer["_id"], "semesterId": semester["_id"]})
        .sort("code", 1)
        .to_list()
    )
    stats_pipeline: list[Doc] = [
        {"$match": {"classSectionId": {"$in": [s["_id"] for s in sections]}}},
        {
            "$group": {
                "_id": "$classSectionId",
                "graded": {"$sum": {"$cond": [{"$ne": ["$finalScore", None]}, 1, 0]}},
                "locked": {"$sum": {"$cond": ["$isLocked", 1, 0]}},
            }
        },
    ]

    async def stats() -> list[Doc]:
        return await (await db["grades"].aggregate(stats_pipeline)).to_list()

    courses, grade_stats = await asyncio.gather(
        db["courses"]
        .find({"_id": {"$in": [s["courseId"] for s in sections]}}, {"code": 1, "name": 1, "credits": 1})
        .to_list(),
        stats(),
    )
    course_by = {str(c["_id"]): c for c in courses}
    stat_by = {str(g["_id"]): g for g in grade_stats}

    def row(s: Doc) -> dict[str, Any]:
        c = course_by.get(str(s["courseId"])) or {}
        st = stat_by.get(str(s["_id"]))
        out = {
            "id": str(s["_id"]),
            "code": s["code"],
            "courseCode": c.get("code", "?"),
            "courseName": c.get("name", ""),
            "credits": c.get("credits", 0),
            "enrolledCount": s["enrolledCount"],
            "capacity": s["capacity"],
            "gradedCount": st["graded"] if st else 0,
            "locked": bool(st and st["locked"] > 0 and st["locked"] >= s["enrolledCount"]),
        }
        if s.get("status") == "cancelled":
            out["cancelled"] = True  # Gđ 13 — khóa chỉ có ở lớp hủy (golden "lớp của mình" giữ nguyên)
        return out

    # lớp đã hủy xếp CUỐI (sắp ổn định: các lớp còn mở vẫn theo mã) — trang/E2E/video mở "lớp đầu"
    sections.sort(key=lambda s: s.get("status") == "cancelled")
    return {"semesterCode": semester["code"], "items": [row(s) for s in sections]}


async def get_section_roster(db: AsyncDatabase[Doc], actor: CurrentUser, section_id: str) -> dict[str, Any] | None:
    lecturer = await find_lecturer(db, actor)
    if lecturer is None:
        return None
    section = await find_owned_section(db, lecturer["_id"], section_id)
    return await build_roster(db, section) if section else None


async def get_section_roster_for_admin(
    db: AsyncDatabase[Doc], actor: CurrentUser, section_id: str
) -> dict[str, Any] | None:
    """Danh sách lớp + điểm cho PHÒNG ĐÀO TẠO (xuất CSV): mọi lớp, chỉ khi đúng vai trò admin (lớp phòng thủ thứ 2)."""
    oid = to_object_id(section_id)
    if actor["role"] != "admin" or oid is None:
        return None
    section = await db["classsections"].find_one({"_id": oid})
    return await build_roster(db, section) if section else None


async def build_roster(db: AsyncDatabase[Doc], section: Doc) -> dict[str, Any]:
    course, semester, enrollments = await asyncio.gather(
        db["courses"].find_one({"_id": section["courseId"]}, {"code": 1, "name": 1, "credits": 1}),
        db["semesters"].find_one({"_id": section["semesterId"]}, {"code": 1}),
        db["enrollments"].find({"classSectionId": section["_id"]}, {"studentId": 1}).to_list(),
    )
    student_ids = [e["studentId"] for e in enrollments]
    students, grades = await asyncio.gather(
        db["students"].find({"_id": {"$in": student_ids}}, {"studentCode": 1, "fullName": 1, "className": 1}).to_list(),
        db["grades"]
        .find({"studentId": {"$in": student_ids}, "courseId": section["courseId"], "semesterId": section["semesterId"]})
        .to_list(),
    )
    grade_by = {str(g["studentId"]): g for g in grades}
    rows: list[dict[str, Any]] = []
    for s in students:
        g = grade_by.get(str(s["_id"])) or {}
        rows.append(
            {
                "studentId": str(s["_id"]),
                "studentCode": s["studentCode"],
                "fullName": s["fullName"],
                "className": s.get("className") or "",
                "attendance": g.get("attendance"),
                "midterm": g.get("midterm"),
                "final": g.get("final"),
                "finalScore": g.get("finalScore"),
                "letter": g.get("letter"),
            }
        )
    # Sắp theo TÊN (chữ cuối) rồi họ — như ICU "vi" của bản TS (app/domain/vi_collation.py, có bộ đối chiếu)
    rows.sort(key=lambda r: roster_sort_key(r["fullName"]))
    return {
        "section": {
            "id": str(section["_id"]),
            "code": section["code"],
            "courseCode": (course or {}).get("code", "?"),
            "courseName": (course or {}).get("name", ""),
            "credits": (course or {}).get("credits", 0),
            "semesterCode": (semester or {}).get("code", ""),
        },
        "weights": dict(DEFAULT_WEIGHTS),
        "locked": len(grades) > 0 and all(g.get("isLocked") for g in grades) and len(grades) >= len(rows),
        "rows": rows,
    }


# ---------------------------------------------------------------- T6.05 gói D: GHI (nhập + khóa điểm)

NOT_OWNED = "Không tìm thấy lớp, hoặc bạn không được phân công lớp này."
CANCELLED_CLASS = "Lớp đã bị hủy — không nhập hoặc khóa điểm được."


async def save_grades(db: AsyncDatabase[Doc], actor: CurrentUser, section_id: str, data: GradeSheetInput) -> Doc:
    """Lưu điểm (cho phép lưu dở: ô trống = null). Bỏ qua dòng không đổi; mọi thay đổi trong 1 transaction + 1 AuditLog.
    Lớp của GV khác → NOT_FOUND như không tồn tại (chống IDOR)."""
    lecturer = await find_lecturer(db, actor)
    if lecturer is None:
        return err("Chỉ giảng viên mới được nhập điểm.", "FORBIDDEN")
    section = await find_owned_section(db, lecturer["_id"], section_id)
    if section is None:
        return err(NOT_OWNED, "NOT_FOUND")
    if section.get("status") == "cancelled":
        return err(CANCELLED_CLASS, "CLASS_CANCELLED")
    course = await db["courses"].find_one({"_id": section["courseId"]}, {"credits": 1})
    if course is None:
        return err("Dữ liệu học phần không đầy đủ.", "NOT_FOUND")
    enrolled = {
        str(e["studentId"])
        for e in await db["enrollments"].find({"classSectionId": section["_id"]}, {"studentId": 1}).to_list()
    }
    rows = [{**r.model_dump(), "studentId": str(ObjectId(r.studentId))} for r in data.rows]
    if any(r["studentId"] not in enrolled for r in rows):
        return err("Có sinh viên không thuộc lớp này. Vui lòng tải lại trang.", "VALIDATION")

    async def tx(s: AsyncClientSession) -> int | str:
        existing = (
            await db["grades"]
            .find(
                {
                    "courseId": section["courseId"],
                    "semesterId": section["semesterId"],
                    "studentId": {"$in": [ObjectId(r["studentId"]) for r in rows]},
                },
                session=s,
            )
            .to_list()
        )
        if any(g.get("isLocked") for g in existing):
            return "LOCKED"
        before = {str(g["studentId"]): g for g in existing}
        ts = timestamp()
        saved = 0
        for r in rows:
            parts: ScoreParts = {"attendance": r["attendance"], "midterm": r["midterm"], "final": r["final"]}
            prev = before.get(r["studentId"])
            if prev is not None and all(prev.get(k) == v for k, v in parts.items()):
                continue
            if prev is None and all(v is None for v in parts.values()):
                continue
            final_score = compute_final_score(parts, DEFAULT_WEIGHTS)
            letter = None if final_score is None else to_letter_grade(final_score)
            await db["grades"].update_one(
                {
                    "studentId": ObjectId(r["studentId"]),
                    "courseId": section["courseId"],
                    "semesterId": section["semesterId"],
                },
                {
                    "$set": {
                        "classSectionId": section["_id"],
                        "credits": course["credits"],
                        "attendance": js_num(parts["attendance"]),
                        "midterm": js_num(parts["midterm"]),
                        "final": js_num(parts["final"]),
                        "weights": dict(DEFAULT_WEIGHTS),
                        "finalScore": js_num(final_score),
                        "letter": letter["letter"] if letter else None,
                        "gpa4": js_num(letter["gpa4"]) if letter else None,
                        "enteredBy": lecturer["_id"],
                        "updatedAt": ts,
                    },
                    "$setOnInsert": {"isLocked": False, "createdAt": ts},
                },
                upsert=True,
                session=s,
            )
            saved += 1
        if saved > 0:
            meta = {"classCode": section["code"], "rows": saved}
            log = audit(actor, "grade.update", "ClassSection", section["_id"], meta, ts)
            await db["auditlogs"].insert_one({**log, "actorRole": "lecturer"}, session=s)
        return saved

    try:
        outcome = await with_transaction(tx)
    except PyMongoError:
        logger.exception("[save_grades]")
        return err("Không lưu được điểm. Vui lòng thử lại.")
    if outcome == "LOCKED":
        return err("Bảng điểm đã khóa, không thể sửa. Liên hệ Phòng Đào tạo nếu cần điều chỉnh.", "LOCKED")
    return ok({"saved": outcome})


async def lock_grades(db: AsyncDatabase[Doc], actor: CurrentUser, section_id: str, now: datetime) -> Doc:
    """Khóa bảng điểm (= công bố): chỉ khi MỌI sinh viên của lớp đã đủ 3 điểm thành phần → báo từng SV."""
    lecturer = await find_lecturer(db, actor)
    if lecturer is None:
        return err("Chỉ giảng viên mới được khóa điểm.", "FORBIDDEN")
    section = await find_owned_section(db, lecturer["_id"], section_id)
    if section is None:
        return err(NOT_OWNED, "NOT_FOUND")
    if section.get("status") == "cancelled":
        return err(CANCELLED_CLASS, "CLASS_CANCELLED")

    async def tx(s: AsyncClientSession) -> int | str | dict[str, int]:
        enrollments = (
            await db["enrollments"].find({"classSectionId": section["_id"]}, {"studentId": 1}, session=s).to_list()
        )
        student_ids = [e["studentId"] for e in enrollments]
        if not student_ids:
            return "EMPTY"
        grades = (
            await db["grades"]
            .find(
                {
                    "studentId": {"$in": student_ids},
                    "courseId": section["courseId"],
                    "semesterId": section["semesterId"],
                },
                session=s,
            )
            .to_list()
        )
        complete = [g for g in grades if g.get("finalScore") is not None]
        if len(complete) < len(student_ids):
            return {"missing": len(student_ids) - len(complete)}
        ts = timestamp()
        res = await db["grades"].update_many(
            {"_id": {"$in": [g["_id"] for g in grades]}}, {"$set": {"isLocked": True, "updatedAt": ts}}, session=s
        )
        meta = {"classCode": section["code"], "rows": res.modified_count}
        log = audit(actor, "grade.lock", "ClassSection", section["_id"], meta, ts)
        await db["auditlogs"].insert_one({**log, "actorRole": "lecturer"}, session=s)
        return res.modified_count

    try:
        outcome = await with_transaction(tx)
    except PyMongoError:
        logger.exception("[lock_grades]")
        return err("Không khóa được bảng điểm. Vui lòng thử lại.")
    if outcome == "EMPTY":
        return err("Lớp chưa có sinh viên.", "EMPTY")
    if isinstance(outcome, dict):
        return err(f"Còn {outcome['missing']} sinh viên chưa đủ điểm — không thể khóa.", "INCOMPLETE")
    assert isinstance(outcome, int)
    if outcome > 0:
        await _notify_grades_published(db, section, now)
    return ok({"locked": outcome})


async def _notify_grades_published(db: AsyncDatabase[Doc], section: Doc, now: datetime) -> None:
    """Điểm lớp đã khóa = đã công bố → báo từng SV trong lớp (T4.07). NGOÀI transaction, không ném lỗi."""
    try:
        course, enrollments = await asyncio.gather(
            db["courses"].find_one({"_id": section["courseId"]}, {"code": 1, "name": 1}),
            db["enrollments"].find({"classSectionId": section["_id"]}, {"studentId": 1}).to_list(),
        )
        students = (
            await db["students"].find({"_id": {"$in": [e["studentId"] for e in enrollments]}}, {"userId": 1}).to_list()
        )
        title = f"Đã có điểm {course['code'] if course else ''} {course['name'] if course else ''}".strip()
        await notify(
            db,
            [st["userId"] for st in students],
            "grade.published",
            title,
            now,
            body=f"Giảng viên đã công bố (khóa) điểm lớp {section['code']}.",
            href="/sinh-vien/ket-qua",
        )
    except PyMongoError:
        logger.exception("[notify_grades_published]")
