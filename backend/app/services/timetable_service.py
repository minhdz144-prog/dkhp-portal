"""THỜI KHÓA BIỂU (T2.04) — bản Python của `src/server/services/timetable.service.ts` (T6.04 gói B + C).

Sinh viên: lớp đã đăng ký; giảng viên: lớp được phân công — của học kỳ hiện tại. Trả sẵn `TimetableItem[]` cho
component `WeekTimetable`. Tệp .ics vẫn đóng gói ở route handler của Next (dữ liệu lấy từ đây).
"""

import asyncio
import math
from collections.abc import Callable
from datetime import datetime, timedelta
from typing import Any

from pymongo.asynchronous.database import AsyncDatabase

from app.core.db import Doc
from app.domain.datetime_vn import to_vn
from app.schemas.auth import CurrentUser
from app.schemas.common import iso_js, to_object_id

WEEK = timedelta(days=7)


def lecturer_name(doc: Doc) -> str:
    title = doc.get("academicTitle")
    return f"{title} {doc['fullName']}" if title else doc["fullName"]


def vn_weekday(now: datetime) -> int:
    """Thứ theo giờ VN: 2 = Thứ 2 … 8 = Chủ nhật."""
    return to_vn(now).weekday() + 2


async def _build(
    db: AsyncDatabase[Doc],
    section_filter: Doc,
    semester: Doc,
    now: datetime,
    extra_of: Callable[[Doc, str | None], str],
) -> dict[str, Any]:
    sections = await db["classsections"].find(section_filter).sort("code", 1).to_list()
    # Chưa có lớp → không truy vấn thêm (T4.04)
    if sections:
        courses, lecturers = await asyncio.gather(
            db["courses"]
            .find({"_id": {"$in": [s["courseId"] for s in sections]}}, {"code": 1, "name": 1, "credits": 1})
            .to_list(),
            db["lecturers"]
            .find(
                {"_id": {"$in": [s["lecturerId"] for s in sections if s.get("lecturerId")]}},
                {"fullName": 1, "academicTitle": 1},
            )
            .to_list(),
        )
    else:
        courses, lecturers = [], []
    course_by = {str(c["_id"]): c for c in courses}
    lecturer_by = {str(lec["_id"]): lecturer_name(lec) for lec in lecturers}

    elapsed = now - semester["startDate"]
    in_semester = elapsed >= timedelta(0) and now <= semester["endDate"]
    current_week = math.floor(elapsed / WEEK) + 1 if in_semester else None

    items: list[dict[str, Any]] = []
    for s in sections:
        c = course_by.get(str(s["courseId"])) or {}
        for i, slot in enumerate(s.get("schedule", [])):
            items.append(
                {
                    "key": f"{s['_id']}-{i}",
                    "courseCode": c.get("code", "?"),
                    "title": c.get("name", ""),
                    "subtitle": " · ".join(x for x in (s["code"], slot.get("room")) if x),
                    "dayOfWeek": slot["dayOfWeek"],
                    "startPeriod": slot["startPeriod"],
                    "endPeriod": slot["endPeriod"],
                    "weeks": list(slot["weeks"]),
                    "tone": "enrolled",
                }
            )

    def section_view(s: Doc) -> dict[str, Any]:
        c = course_by.get(str(s["courseId"])) or {}
        lec = lecturer_by.get(str(s["lecturerId"])) if s.get("lecturerId") else None
        return {
            "code": s["code"],
            "courseCode": c.get("code", "?"),
            "courseName": c.get("name", ""),
            "credits": c.get("credits", 0),
            "extra": extra_of(s, lec),
        }

    return {
        "semester": {
            "code": semester["code"],
            "name": semester["name"],
            "startDate": iso_js(semester["startDate"]),
            "endDate": iso_js(semester["endDate"]),
        },
        "currentWeek": current_week,
        "today": vn_weekday(now),
        "items": items,
        "sections": [section_view(s) for s in sections],
        "totalCredits": sum((course_by.get(str(s["courseId"])) or {}).get("credits", 0) for s in sections),
    }


async def get_student_timetable(db: AsyncDatabase[Doc], actor: CurrentUser, now: datetime) -> dict[str, Any] | None:
    user_id = to_object_id(actor["id"])
    if actor["role"] != "student" or user_id is None:
        return None
    student, semester = await asyncio.gather(
        db["students"].find_one({"userId": user_id}, {"_id": 1}), db["semesters"].find_one({"isCurrent": True})
    )
    if student is None or semester is None:
        return None
    enrolled = (
        await db["enrollments"]
        .find({"studentId": student["_id"], "semesterId": semester["_id"]}, {"classSectionId": 1})
        .to_list()
    )
    ids = [e["classSectionId"] for e in enrolled]
    return await _build(db, {"_id": {"$in": ids}}, semester, now, lambda _s, lec: lec or "Chưa phân công giảng viên")


async def get_lecturer_timetable(db: AsyncDatabase[Doc], actor: CurrentUser, now: datetime) -> dict[str, Any] | None:
    user_id = to_object_id(actor["id"])
    if actor["role"] != "lecturer" or user_id is None:
        return None
    lecturer, semester = await asyncio.gather(
        db["lecturers"].find_one({"userId": user_id}, {"_id": 1}), db["semesters"].find_one({"isCurrent": True})
    )
    if lecturer is None or semester is None:
        return None
    return await _build(
        db,
        {"semesterId": semester["_id"], "lecturerId": lecturer["_id"], "status": "open"},
        semester,
        now,
        lambda s, _lec: f"Sĩ số {s['enrolledCount']}/{s['capacity']}",
    )
