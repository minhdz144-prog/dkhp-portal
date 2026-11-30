"""BẢNG ĐIỀU KHIỂN + NHẬT KÝ PHÒNG ĐÀO TẠO (T3.04) — bản Python của `dashboard.service.ts` (T6.04 gói D).

Số liệu học kỳ hiện tại tính bằng aggregate ở DB (không kéo hàng nghìn bản ghi về ứng dụng).
"""

import asyncio
from typing import Any

from pymongo.asynchronous.database import AsyncDatabase

from app.core.db import Doc
from app.domain.js import js_round, js_str
from app.domain.money import format_vnd
from app.schemas.common import iso_js, paginated
from app.services.class_cancel_common import pending_cancellations

RECENT_ACTIONS = [
    "enrollment.register",
    "enrollment.cancel",
    "grade.lock",
    "admin.create",
    "admin.update",
    "admin.delete",
    "admin.cancel_class",  # Gđ 13
]


async def _agg(db: AsyncDatabase[Doc], collection: str, pipeline: list[Doc]) -> list[Doc]:
    return await (await db[collection].aggregate(pipeline)).to_list()


async def get_dashboard(db: AsyncDatabase[Doc]) -> dict[str, Any]:
    semester = await db["semesters"].find_one({"isCurrent": True})
    active_students = await db["students"].count_documents({"status": "dang-hoc"})
    recent_docs = (
        await db["auditlogs"].find({"action": {"$in": RECENT_ACTIONS}}).sort("createdAt", -1).limit(8).to_list()
    )
    recent = [
        {
            "id": str(log["_id"]),
            "action": log["action"],
            "actorRole": log["actorRole"],
            "classCode": _coalesce(
                (log.get("metadata") or {}).get("classCode"), (log.get("metadata") or {}).get("code")
            ),
            "at": iso_js(log["createdAt"]),
        }
        for log in recent_docs
    ]
    stats: dict[str, Any] = {
        "activeStudents": active_students,
        "registeredStudents": 0,
        "enrollments": 0,
        "openClasses": 0,
        "fullClasses": 0,
        "belowThresholdClasses": 0,
        "seatsUsed": 0,
        "seatsTotal": 0,
        "belowMinCreditStudents": 0,
        "avgCredits": 0,
        "waiting": 0,
    }
    if semester is None:
        return {"semester": None, "stats": stats, "byCohort": [], "fullest": [], "belowThreshold": [], "recent": recent}

    sem_id = semester["_id"]
    class_agg, per_student, by_cohort, sections, waiting = await asyncio.gather(
        _agg(
            db,
            "classsections",
            [
                {"$match": {"semesterId": sem_id, "status": "open"}},
                {
                    "$group": {
                        "_id": None,
                        "open": {"$sum": 1},
                        "full": {"$sum": {"$cond": [{"$gte": ["$enrolledCount", "$capacity"]}, 1, 0]}},
                        "below": {"$sum": {"$cond": [{"$lt": ["$enrolledCount", "$minToOpen"]}, 1, 0]}},
                        "used": {"$sum": "$enrolledCount"},
                        "total": {"$sum": "$capacity"},
                    }
                },
            ],
        ),
        # Tổng tín chỉ mỗi SV đã ĐK trong học kỳ → số SV đã ĐK, TB tín chỉ, số SV dưới mức tối thiểu
        _agg(
            db,
            "enrollments",
            [
                {"$match": {"semesterId": sem_id}},
                {"$group": {"_id": "$studentId", "credits": {"$sum": "$credits"}, "n": {"$sum": 1}}},
                {
                    "$group": {
                        "_id": None,
                        "registered": {"$sum": 1},
                        "enrollments": {"$sum": "$n"},
                        "avg": {"$avg": "$credits"},
                        "belowMin": {"$sum": {"$cond": [{"$lt": ["$credits", semester["minCredits"]]}, 1, 0]}},
                    }
                },
            ],
        ),
        _agg(
            db,
            "enrollments",
            [
                {"$match": {"semesterId": sem_id}},
                {
                    "$lookup": {
                        "from": "students",
                        "localField": "studentId",
                        "foreignField": "_id",
                        "as": "s",
                        "pipeline": [{"$project": {"cohort": 1}}],
                    }
                },
                {"$unwind": "$s"},
                {"$group": {"_id": "$s.cohort", "ids": {"$addToSet": "$studentId"}, "enrollments": {"$sum": 1}}},
                {"$project": {"students": {"$size": "$ids"}, "enrollments": 1}},
                {"$sort": {"_id": 1}},
            ],
        ),
        db["classsections"]
        .find(
            {"semesterId": sem_id, "status": "open"},
            {"code": 1, "courseId": 1, "enrolledCount": 1, "capacity": 1, "minToOpen": 1},
        )
        .to_list(),
        db["waitlistentries"].count_documents({"semesterId": sem_id}),
    )
    courses = await db["courses"].find({"_id": {"$in": [s["courseId"] for s in sections]}}, {"name": 1}).to_list()
    course_name = {str(c["_id"]): c["name"] for c in courses}

    def alert(s: Doc) -> dict[str, Any]:
        return {
            "id": str(s["_id"]),
            "code": s["code"],
            "courseName": course_name.get(str(s["courseId"]), ""),
            "enrolled": s["enrolledCount"],
            "capacity": s["capacity"],
            "minToOpen": s.get("minToOpen") or 0,
        }

    c = class_agg[0] if class_agg else {}
    p = per_student[0] if per_student else {}
    stats.update(
        {
            "registeredStudents": p.get("registered", 0),
            "enrollments": p.get("enrollments", 0),
            "openClasses": c.get("open", 0),
            "fullClasses": c.get("full", 0),
            "belowThresholdClasses": c.get("below", 0),
            "seatsUsed": c.get("used", 0),
            "seatsTotal": c.get("total", 0),
            "belowMinCreditStudents": p.get("belowMin", 0),
            "avgCredits": js_round((p.get("avg") or 0) * 10) / 10,
            "waiting": waiting,
        }
    )
    # Sắp giảm dần ổn định như comparator (b − a) của JS
    fullest = sorted(sections, key=lambda s: s["enrolledCount"] / s["capacity"], reverse=True)[:6]
    below = sorted(
        (s for s in sections if s["enrolledCount"] < (s.get("minToOpen") or 0)), key=lambda s: s["enrolledCount"]
    )[:6]
    pending = await pending_cancellations(db, sem_id)
    out: dict[str, Any] = {
        "semester": {
            "id": str(sem_id),
            "code": semester["code"],
            "name": semester["name"],
            "minCredits": semester["minCredits"],
            "maxCredits": semester["maxCredits"],
        },
        "stats": stats,
        "byCohort": [
            {"cohort": b["_id"], "students": b["students"], "enrollments": b["enrollments"]} for b in by_cohort
        ],
        "fullest": [alert(s) for s in fullest],
        "belowThreshold": [alert(s) for s in below],
        "recent": recent,
    }
    if pending:  # Gđ 13: thẻ "N lớp đang hủy dở" — khóa chỉ có khi > 0 (golden `getDashboard.json` giữ nguyên)
        out["pendingCancellations"] = pending
    return out


def _summary(m: Doc) -> str:
    parts: list[Any] = [
        m.get("classCode"),
        m.get("courseCode"),
        m.get("code"),
        m.get("name"),
        f"{_js(m['rows'])} dòng" if "rows" in m else None,
        f"sĩ số sau: {_js(m['enrolledCountAfter'])}/{_js(m.get('capacity', _MISSING))}"
        if "enrolledCountAfter" in m
        else None,
        (
            f"sửa {len(m['fixed'])} lớp: "
            + ", ".join(f"{f['code']} {_js(f['before'])}→{_js(f['after'])}" for f in m["fixed"])
        )
        if isinstance(m.get("fixed"), list)
        else None,
        m.get("reasonLabel"),  # Gđ 13 — hủy lớp: lý do + sĩ số lúc hủy (khóa chỉ có ở nhật ký hủy lớp)
        f"{_js(m['enrolledAt'])} SV đã đăng ký" if "enrolledAt" in m else None,
        # Gđ 14 — học phí: mã lệnh · SV · số tiền · ghi chú hoàn tay
        m.get("txnRef"),
        f"SV {m['studentCode']}" if ("studentCode" in m and "txnRef" in m) or "txnRefs" in m else None,
        format_vnd(int(m["amount"]))
        if isinstance(m.get("amount"), int) and ("txnRef" in m or "txnRefs" in m)
        else None,
        m.get("note") if "txnRefs" in m else None,
    ]
    return " · ".join(str(x) for x in parts if x)


_MISSING = object()


def _coalesce(*values: Any) -> Any:
    """`a ?? b` của JS: chỉ bỏ qua None (Python `or` bỏ qua cả "" và 0)."""
    return next((v for v in values if v is not None), None)


def _js(v: Any) -> str:
    """Nội suy `${v}` của JS: số 5 → "5" (không phải "5.0"); null → "null"; trường thiếu → "undefined"."""
    if v is _MISSING:
        return "undefined"
    if v is None:
        return "null"
    return js_str(v) if isinstance(v, int | float) and not isinstance(v, bool) else str(v)


async def list_audit_logs(db: AsyncDatabase[Doc], group: str, page: int, page_size: int) -> dict[str, Any]:
    """Nhật ký hệ thống (AuditLog) — phân trang, lọc theo nhóm hành động (`enrollment.`, `grade.`, `admin.`)."""
    flt: Doc = {} if group == "all" else {"action": {"$regex": f"^{group}\\."}}
    total, docs = await asyncio.gather(
        db["auditlogs"].count_documents(flt),
        db["auditlogs"].find(flt).sort("createdAt", -1).skip((page - 1) * page_size).limit(page_size).to_list(),
    )
    items = [
        {
            "id": str(log["_id"]),
            "action": log["action"],
            "actorRole": log["actorRole"],
            "targetType": log["targetType"],
            "summary": _summary(log.get("metadata") or {}),
            "at": iso_js(log["createdAt"]),
        }
        for log in docs
    ]
    return paginated(items, total, page, page_size)
