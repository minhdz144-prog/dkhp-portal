"""DỮ LIỆU MÀN HÌNH ĐĂNG KÝ HỌC PHẦN (T2.03) — CHỈ ĐỌC. Bản Python của `registration-board.service.ts`.

Gom 1 lần mọi thứ màn hình cần: đợt đăng ký, lớp mở, lớp đã đăng ký, hàng chờ, điểm tiên quyết của SV.
Màn hình chạy lại CÁC LUẬT THUẦN (bản TS) ngay trên trình duyệt để "xem trước"; máy chủ vẫn kiểm tra lại toàn bộ khi
gửi — trình duyệt không phải nơi bảo đảm. Kết quả là JSON thuần (id chuỗi, ngày ISO kiểu JS) — khớp golden master.
"""

import asyncio
from datetime import datetime
from typing import Any

from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase

from app.core.db import Doc
from app.domain.constants import semester_index_of
from app.domain.tuition import tuition_view
from app.rules import PeriodInfo, StudentInfo, check_cancel_allowed, is_student_eligible, pick_open_period
from app.schemas.auth import CurrentUser
from app.schemas.common import iso_js, to_object_id


def _period_view(p: PeriodInfo) -> dict[str, str]:
    return {
        "id": p["id"],
        "name": p["name"],
        "openAt": iso_js(p["openAt"]),
        "closeAt": iso_js(p["closeAt"]),
        "cancelDeadline": iso_js(p["cancelDeadline"] or p["closeAt"]),
    }


def _lecturer_name(doc: Doc) -> str:
    title = doc.get("academicTitle")
    return f"{title} {doc['fullName']}" if title else doc["fullName"]


async def get_registration_board(
    db: AsyncDatabase[Doc], actor: CurrentUser, now: datetime, semester_id: ObjectId | None = None
) -> dict[str, Any] | None:
    """`semester_id` (Gđ 12): trang nguyện vọng xem lớp của học kỳ CỦA ĐỢT; bỏ trống = học kỳ hiện tại (như cũ)."""
    user_id = to_object_id(actor["id"])
    if actor["role"] != "student" or user_id is None:
        return None
    semester_filter: Doc = {"_id": semester_id} if semester_id is not None else {"isCurrent": True}
    student, semester = await asyncio.gather(
        db["students"].find_one({"userId": user_id}), db["semesters"].find_one(semester_filter)
    )
    if student is None or semester is None:
        return None
    sid, sem_id = student["_id"], semester["_id"]

    period_docs, section_docs, enrollments, curriculum, wait_counts, my_entries = await asyncio.gather(
        db["registrationperiods"].find({"semesterId": sem_id}).to_list(),
        db["classsections"].find({"semesterId": sem_id, "status": "open"}).sort("code", 1).to_list(),
        db["enrollments"].find({"studentId": sid, "semesterId": sem_id}, {"classSectionId": 1}).to_list(),
        db["curriculums"].find_one({"majorId": student["majorId"], "cohort": student["cohort"]}),
        _aggregate(db, [{"$match": {"semesterId": sem_id}}, {"$group": {"_id": "$classSectionId", "n": {"$sum": 1}}}]),
        db["waitlistentries"]
        .find({"studentId": sid, "semesterId": sem_id}, {"classSectionId": 1, "createdAt": 1})
        .to_list(),
    )
    waiting = {str(w["_id"]): w["n"] for w in wait_counts}

    async def position(e: Doc) -> dict[str, Any]:
        ahead = await db["waitlistentries"].count_documents(
            {
                "classSectionId": e["classSectionId"],
                "$or": [
                    {"createdAt": {"$lt": e["createdAt"]}},
                    {"createdAt": e["createdAt"], "_id": {"$lt": e["_id"]}},
                ],
            }
        )
        return {
            "sectionId": str(e["classSectionId"]),
            "position": 1 + ahead,
            "total": waiting.get(str(e["classSectionId"]), 1),
        }

    my_waitlist = list(await asyncio.gather(*(position(e) for e in my_entries)))

    # ---- đợt đăng ký (luật 1) ----
    periods = _to_periods(period_docs)
    info: StudentInfo = {
        "id": str(sid),
        "cohort": student["cohort"],
        "majorId": str(student["majorId"]),
        "status": student.get("status") or "dang-hoc",
    }
    pick = pick_open_period(periods, info, now)
    can_cancel = check_cancel_allowed(periods, info, now)["ok"]
    eligible = [p for p in periods if is_student_eligible(p, info)]
    nearest = sorted(eligible, key=lambda p: abs((p["openAt"] - now).total_seconds()))
    period: dict[str, Any]
    if "id" in pick:
        period = {"kind": "open", "period": _period_view(pick), "canCancel": can_cancel}  # type: ignore[arg-type]
    elif pick["code"] == "PERIOD_NOT_OPEN":
        upcoming = sorted((p for p in eligible if now < p["openAt"]), key=lambda p: p["openAt"])[0]
        period = {"kind": "upcoming", "period": _period_view(upcoming), "message": pick["message"]}
    else:
        kind = {"NOT_ELIGIBLE": "not-eligible", "PERIOD_CLOSED": "closed"}.get(pick["code"], "none")
        period = {
            "kind": kind,
            "message": pick["message"],
            "canCancel": can_cancel,
            "period": _period_view(nearest[0]) if nearest else None,
        }

    # ---- học phần + lớp ----
    course_ids = list(dict.fromkeys(s["courseId"] for s in section_docs))
    course_docs = (
        await db["courses"]
        .find({"_id": {"$in": course_ids}}, {"code": 1, "name": 1, "credits": 1, "prerequisites": 1})
        .to_list()
    )
    prereq_ids = list(dict.fromkeys(p["courseId"] for c in course_docs for p in c.get("prerequisites") or []))
    lecturer_ids = [s["lecturerId"] for s in section_docs if s.get("lecturerId")]
    prereq_docs, lecturers, grades = await asyncio.gather(
        db["courses"].find({"_id": {"$in": prereq_ids}}, {"code": 1, "name": 1}).to_list(),
        db["lecturers"].find({"_id": {"$in": lecturer_ids}}, {"fullName": 1, "academicTitle": 1}).to_list(),
        db["grades"]
        .find(
            {"studentId": sid, "courseId": {"$in": prereq_ids + course_ids}, "finalScore": {"$ne": None}},
            {"courseId": 1, "finalScore": 1},
        )
        .to_list(),
    )
    prereq_by = {str(c["_id"]): c for c in prereq_docs}
    lecturer_by = {str(lec["_id"]): _lecturer_name(lec) for lec in lecturers}
    best: dict[str, float] = {}
    for g in grades:
        cid, score = str(g["courseId"]), g.get("finalScore")
        if isinstance(score, int | float) and score > best.get(cid, -1):
            best[cid] = score

    index = semester_index_of(student["cohort"], semester["academicYear"], semester["term"])
    sems: list[Doc] = (curriculum or {}).get("semesters") or []
    plan_sem = next((s for s in sems if s.get("index") == index), None)
    plan = {str(c["courseId"]): c.get("type") for c in (plan_sem or {}).get("courses") or []}
    in_curriculum = {str(c["courseId"]): c.get("type") for s in sems for c in s.get("courses") or []}

    def course_view(c: Doc) -> dict[str, Any]:
        cid = str(c["_id"])
        return {
            "id": cid,
            "code": c["code"],
            "name": c["name"],
            "credits": c["credits"],
            "inPlan": cid in plan,
            "type": in_curriculum.get(cid),
            "bestScore": best.get(cid),
            "prerequisites": [
                {
                    "courseId": str(p["courseId"]),
                    "code": prereq_by.get(str(p["courseId"]), {}).get("code", "?"),
                    "name": prereq_by.get(str(p["courseId"]), {}).get("name", ""),
                    "minScore": p.get("minScore") if p.get("minScore") is not None else 4,
                }
                for p in c.get("prerequisites") or []
            ],
            "sections": [
                {
                    "id": str(s["_id"]),
                    "code": s["code"],
                    "courseId": str(s["courseId"]),
                    "lecturerName": lecturer_by.get(str(s["lecturerId"])) if s.get("lecturerId") else None,
                    "capacity": s["capacity"],
                    "enrolledCount": s["enrolledCount"],
                    "status": "cancelled" if s.get("status") == "cancelled" else "open",
                    "schedule": [
                        {
                            "dayOfWeek": x["dayOfWeek"],
                            "startPeriod": x["startPeriod"],
                            "endPeriod": x["endPeriod"],
                            "weeks": list(x["weeks"]),
                            "room": x.get("room") or "",
                        }
                        for x in s.get("schedule", [])
                    ],
                    "waitingCount": waiting.get(str(s["_id"]), 0),
                }
                for s in section_docs
                if s["courseId"] == c["_id"]
            ],
        }

    # Học phần trong kế hoạch kỳ này lên đầu, rồi theo mã (mã = chữ in hoa + số → so sánh thường = localeCompare)
    courses = sorted((course_view(c) for c in course_docs), key=lambda v: (not v["inPlan"], v["code"]))

    return {
        "semester": {
            "id": str(sem_id),
            "code": semester["code"],
            "name": semester["name"],
            "minCredits": semester["minCredits"],
            "maxCredits": semester["maxCredits"],
            **tuition_view(semester),  # Gđ 14: chỉ khi học kỳ có đơn giá (học phí tạm tính ở trình duyệt)
        },
        "student": {
            "name": student["fullName"],
            "studentCode": student["studentCode"],
            "cohort": student["cohort"],
            "semesterIndex": index,
        },
        "period": period,
        "courses": courses,
        "enrolledSectionIds": [str(e["classSectionId"]) for e in enrollments],
        "myWaitlist": my_waitlist,
        "prerequisiteScores": {str(pid): best[str(pid)] for pid in prereq_ids if str(pid) in best},
        "serverNow": iso_js(now),
    }


async def _aggregate(db: AsyncDatabase[Doc], pipeline: list[Doc]) -> list[Doc]:
    cursor = await db["waitlistentries"].aggregate(pipeline)
    return await cursor.to_list()


def _to_periods(docs: list[Doc]) -> list[PeriodInfo]:
    return [
        {
            "id": str(p["_id"]),
            "name": p["name"],
            "openAt": p["openAt"],
            "closeAt": p["closeAt"],
            "cancelDeadline": p.get("cancelDeadline"),
            "targetCohorts": list(p.get("targetCohorts") or []),
            "targetMajorIds": [str(m) for m in p.get("targetMajorIds") or []],
        }
        for p in docs
    ]
