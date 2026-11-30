"""DỰNG ĐẦU VÀO PHÂN BỔ từ DB (Gđ 12) — CHỈ ĐỌC. Lõi thuần `app/allocation` không biết DB; mọi nơi cần đầu vào (xem
trước khi lưu, chạy thử, phân bổ chính thức, kiểm toán) dựng bằng CÙNG các hàm ở đây → ảnh chụp lúc tính và lúc kiểm
toán giống nhau.

- Lớp: chỉ lớp ĐANG MỞ của học kỳ của đợt; chỗ còn = sĩ số − đã đăng ký; lớp đang có người trong HÀNG CHỜ → 0 (chỗ
  thuộc về hàng chờ — luật công bằng T5.05).
- Tiên quyết: như `load_register_context` (thiếu `minScore` → 4). Điểm: CAO NHẤT qua các lần học (luật 2).
- Lớp cố định: lớp SV đã đăng ký trong học kỳ (từ đợt trước).
"""

import asyncio
from typing import Any, TypedDict

from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase

from app.allocation.types import FixedSection, OfferedCourse, OfferedSection
from app.core.db import Doc
from app.rules import PrerequisiteRequirement, build_best_scores
from app.rules.types import Slot


class SectionSnapshot(TypedDict):
    id: str
    code: str
    courseId: str
    capacity: int
    enrolledCount: int
    remaining: int
    waiting: bool
    status: str
    schedule: list[Slot]


class MarketData(TypedDict):
    maxCredits: int
    courses: list[OfferedCourse]
    sections: list[OfferedSection]
    remaining: dict[str, int]
    snapshot: list[SectionSnapshot]


def slots_of(doc: Doc) -> list[Slot]:
    return [
        {
            "dayOfWeek": s["dayOfWeek"],
            "startPeriod": s["startPeriod"],
            "endPeriod": s["endPeriod"],
            "weeks": list(s["weeks"]),
        }
        for s in doc.get("schedule") or []
    ]


def requirement(p: Doc, prereq_by: dict[str, Doc]) -> PrerequisiteRequirement:
    ref = prereq_by.get(str(p["courseId"]), {})
    min_score = p.get("minScore")
    return {
        "courseId": str(p["courseId"]),
        "code": str(ref.get("code", "?")),
        "name": str(ref.get("name", "")),
        "minScore": float(min_score) if min_score is not None else 4,
    }


async def load_market(db: AsyncDatabase[Doc], semester_id: ObjectId) -> MarketData:
    semester, sec_docs, waiting = await asyncio.gather(
        db["semesters"].find_one({"_id": semester_id}, {"maxCredits": 1}),
        db["classsections"]
        .find(
            {"semesterId": semester_id, "status": "open"},
            {"code": 1, "courseId": 1, "capacity": 1, "enrolledCount": 1, "status": 1, "schedule": 1},
        )
        .to_list(),
        db["waitlistentries"].distinct("classSectionId", {"semesterId": semester_id}),
    )
    waiting_ids = {str(x) for x in waiting}
    course_ids = list({d["courseId"] for d in sec_docs})
    course_docs = (
        await db["courses"].find({"_id": {"$in": course_ids}}, {"code": 1, "credits": 1, "prerequisites": 1}).to_list()
    )
    prereq_ids = list({p["courseId"] for c in course_docs for p in c.get("prerequisites") or []})
    prereq_docs = (
        await db["courses"].find({"_id": {"$in": prereq_ids}}, {"code": 1, "name": 1}).to_list() if prereq_ids else []
    )
    prereq_by = {str(c["_id"]): c for c in prereq_docs}
    courses: list[OfferedCourse] = [
        {
            "id": str(c["_id"]),
            "code": c["code"],
            "credits": c["credits"],
            "prerequisites": [requirement(p, prereq_by) for p in c.get("prerequisites") or []],
        }
        for c in sorted(course_docs, key=lambda c: c["code"])
    ]
    sections: list[OfferedSection] = []
    snapshot: list[SectionSnapshot] = []
    remaining: dict[str, int] = {}
    for d in sorted(sec_docs, key=lambda d: (d["code"], str(d["_id"]))):
        sid = str(d["_id"])
        free = max(0, d["capacity"] - d["enrolledCount"])
        left = 0 if sid in waiting_ids else free
        schedule = slots_of(d)
        sections.append(
            {"id": sid, "code": d["code"], "courseId": str(d["courseId"]), "status": "open", "schedule": schedule}
        )
        remaining[sid] = left
        snapshot.append(
            {
                "id": sid,
                "code": d["code"],
                "courseId": str(d["courseId"]),
                "capacity": d["capacity"],
                "enrolledCount": d["enrolledCount"],
                "remaining": left,
                "waiting": sid in waiting_ids,
                "status": d.get("status") or "open",
                "schedule": schedule,
            }
        )
    return {
        "maxCredits": int(semester["maxCredits"]) if semester else 0,
        "courses": courses,
        "sections": sections,
        "remaining": remaining,
        "snapshot": snapshot,
    }


async def load_student_context(
    db: AsyncDatabase[Doc], semester_id: ObjectId, student_ids: list[ObjectId], courses: list[OfferedCourse]
) -> tuple[dict[str, list[FixedSection]], dict[str, dict[str, float]]]:
    """(lớp cố định, điểm cao nhất theo học phần tiên quyết) của từng SV — 3 lệnh đọc cho cả lô."""
    if not student_ids:
        return {}, {}
    prereq_ids = list({ObjectId(p["courseId"]) for c in courses for p in c["prerequisites"]})
    enrollments, grades = await asyncio.gather(
        db["enrollments"]
        .find(
            {"semesterId": semester_id, "studentId": {"$in": student_ids}},
            {"studentId": 1, "classSectionId": 1, "courseId": 1, "credits": 1},
        )
        .to_list(),
        db["grades"]
        .find(
            {"studentId": {"$in": student_ids}, "courseId": {"$in": prereq_ids}},
            {"studentId": 1, "courseId": 1, "finalScore": 1},
        )
        .to_list()
        if prereq_ids
        else asyncio.sleep(0, result=[]),
    )
    sec_ids = list({e["classSectionId"] for e in enrollments})
    sec_docs = await db["classsections"].find({"_id": {"$in": sec_ids}}, {"schedule": 1}).to_list() if sec_ids else []
    schedule_by = {str(d["_id"]): slots_of(d) for d in sec_docs}
    fixed: dict[str, list[FixedSection]] = {}
    for e in sorted(enrollments, key=lambda e: str(e["classSectionId"])):
        fixed.setdefault(str(e["studentId"]), []).append(
            {
                "sectionId": str(e["classSectionId"]),
                "courseId": str(e["courseId"]),
                "credits": e["credits"],
                "schedule": schedule_by.get(str(e["classSectionId"]), []),
            }
        )
    by_student: dict[str, list[Any]] = {}
    for g in grades:
        by_student.setdefault(str(g["studentId"]), []).append(
            {"courseId": str(g["courseId"]), "finalScore": g.get("finalScore")}
        )
    scores = {sid: dict(build_best_scores(rows)) for sid, rows in by_student.items()}
    return fixed, scores
