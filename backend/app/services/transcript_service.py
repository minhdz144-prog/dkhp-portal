"""KẾT QUẢ HỌC TẬP + TIẾN ĐỘ CTĐT (T3.02) — bản Python của `src/server/services/transcript.service.ts` (T6.04 gói B).

Chỉ đọc, chỉ dữ liệu của CHÍNH sinh viên đang đăng nhập. Công thức GPA ở `app/domain/grading.py` (đối chiếu TS).
⚠ Thứ tự cộng dồn điểm theo thứ tự trả về của DB như bản TS (phép cộng số thực phụ thuộc thứ tự).
"""

import asyncio
from typing import Any, cast

from pymongo.asynchronous.database import AsyncDatabase

from app.core.db import Doc
from app.domain.constants import semester_index_of
from app.domain.grading import GradeForGpa, academic_rank, cumulative_average, is_passed, weighted_average
from app.schemas.auth import CurrentUser
from app.schemas.common import to_object_id


async def _find_student(db: AsyncDatabase[Doc], actor: CurrentUser) -> Doc | None:
    user_id = to_object_id(actor["id"])
    if actor["role"] != "student" or user_id is None:
        return None
    return await db["students"].find_one({"userId": user_id})


async def get_transcript(db: AsyncDatabase[Doc], actor: CurrentUser) -> dict[str, Any] | None:
    student = await _find_student(db, actor)
    if student is None:
        return None
    grades, major = await asyncio.gather(
        db["grades"].find({"studentId": student["_id"]}).to_list(),
        db["majors"].find_one({"_id": student["majorId"]}, {"name": 1}),
    )
    courses, semesters = await asyncio.gather(
        db["courses"].find({"_id": {"$in": [g["courseId"] for g in grades]}}, {"code": 1, "name": 1}).to_list(),
        db["semesters"].find({"_id": {"$in": [g["semesterId"] for g in grades]}}).sort("startDate", 1).to_list(),
    )
    course_by = {str(c["_id"]): c for c in courses}

    history: list[GradeForGpa] = []
    result: list[dict[str, Any]] = []
    for sem in semesters:
        in_sem = [g for g in grades if g["semesterId"] == sem["_id"]]
        rows: list[GradeForGpa] = [
            {"courseId": str(g["courseId"]), "credits": g["credits"], "finalScore": g.get("finalScore")} for g in in_sem
        ]
        history.extend(rows)
        sem_courses = [
            {
                "courseCode": (course_by.get(str(g["courseId"])) or {}).get("code", "?"),
                "courseName": (course_by.get(str(g["courseId"])) or {}).get("name", ""),
                "credits": g["credits"],
                "attendance": g.get("attendance"),
                "midterm": g.get("midterm"),
                "final": g.get("final"),
                "finalScore": g.get("finalScore"),
                "letter": g.get("letter"),
                "passed": is_passed(g.get("finalScore")),
                "locked": bool(g.get("isLocked")),
            }
            for g in in_sem
        ]
        result.append(
            {
                "code": sem["code"],
                "name": sem["name"],
                "courses": sorted(sem_courses, key=lambda c: c["courseCode"]),
                "term": weighted_average(rows),
                "cumulative": cumulative_average(list(history)),
            }
        )

    overall = cumulative_average(history)
    # Học phần đã trượt và CHƯA có lần học nào đạt → cần học lại
    passed_ids = {h["courseId"] for h in history if is_passed(h["finalScore"])}
    failed_pending = len(
        {
            h["courseId"]
            for h in history
            if h["finalScore"] is not None and not is_passed(h["finalScore"]) and h["courseId"] not in passed_ids
        }
    )
    return {
        "student": {
            "name": student["fullName"],
            "code": student["studentCode"],
            "className": student.get("className") or "",
            "majorName": (major or {}).get("name", ""),
            "cohort": student["cohort"],
        },
        "semesters": list(reversed(result)),  # mới nhất lên đầu
        "summary": {
            "gpa10": overall["gpa10"],
            "gpa4": overall["gpa4"],
            "creditsEarned": overall["credits"],
            "rank": academic_rank(overall["gpa4"]),
            "failedPending": failed_pending,
        }
        if overall
        else None,
    }


async def get_curriculum_progress(db: AsyncDatabase[Doc], actor: CurrentUser) -> dict[str, Any] | None:
    """Tiến độ CTĐT: mỗi học phần đã đạt / trượt (cần học lại) / đang học (đã ĐK kỳ này) / chưa học."""
    student = await _find_student(db, actor)
    if student is None:
        return None
    curriculum, grades, current = await asyncio.gather(
        db["curriculums"].find_one({"majorId": student["majorId"], "cohort": student["cohort"]}),
        db["grades"]
        .find({"studentId": student["_id"], "finalScore": {"$ne": None}}, {"courseId": 1, "finalScore": 1})
        .to_list(),
        db["semesters"].find_one({"isCurrent": True}),
    )
    if curriculum is None:
        return None
    enrolled_now: set[str] = set()
    if current is not None:
        rows = (
            await db["enrollments"]
            .find({"studentId": student["_id"], "semesterId": current["_id"]}, {"courseId": 1})
            .to_list()
        )
        enrolled_now = {str(e["courseId"]) for e in rows}
    sems: list[Doc] = curriculum.get("semesters") or []
    course_ids = [c["courseId"] for s in sems for c in s.get("courses") or []]
    courses = (
        await db["courses"]
        .find({"_id": {"$in": course_ids}}, {"code": 1, "name": 1, "credits": 1, "prerequisites": 1})
        .to_list()
    )
    course_by = {str(c["_id"]): c for c in courses}
    best: dict[str, float] = {}
    for g in grades:
        cid, score = str(g["courseId"]), g.get("finalScore")
        if isinstance(score, int | float) and score > best.get(cid, -1):
            best[cid] = score

    earned = 0
    semesters: list[dict[str, Any]] = []
    for s in sorted(sems, key=lambda x: x["index"]):
        lst: list[dict[str, Any]] = []
        for c in s.get("courses") or []:
            cid = str(c["courseId"])
            course = course_by.get(cid) or {}
            score = best.get(cid)
            if is_passed(score):
                status = "passed"
            elif cid in enrolled_now:
                status = "studying"
            elif score is not None:
                status = "failed"
            else:
                status = "planned"
            if status == "passed":
                earned += course.get("credits", 0)
            lst.append(
                {
                    "code": course.get("code", "?"),
                    "name": course.get("name", ""),
                    "credits": course.get("credits", 0),
                    "type": c.get("type") or "bat-buoc",
                    "prerequisites": [
                        (course_by.get(str(p["courseId"])) or {}).get("code", "?")
                        for p in course.get("prerequisites") or []
                    ],
                    "status": status,
                    "bestScore": score,
                }
            )
        semesters.append({"index": s["index"], "credits": sum(x["credits"] for x in lst), "courses": lst})

    return {
        "name": curriculum["name"],
        "source": cast(str, curriculum.get("source") or "mo-phong"),
        "officialUrl": curriculum.get("officialUrl"),
        "totalCredits": curriculum["totalCredits"],
        "earnedCredits": earned,
        "currentIndex": semester_index_of(student["cohort"], current["academicYear"], current["term"])
        if current
        else None,
        "cohort": student["cohort"],
        "maxCredits": current.get("maxCredits", 25) if current else 25,
        "semesters": semesters,
    }
