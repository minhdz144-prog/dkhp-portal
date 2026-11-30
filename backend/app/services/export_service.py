"""TẢI DỮ LIỆU CỦA TÔI (T11.02) — 1 tệp JSON gồm dữ liệu của CHÍNH sinh viên đang đăng nhập.

- Đầu ra ALLOWLIST: chiếu từng trường tường minh từ các service ĐỌC sẵn có; KHÔNG `_id`, mật khẩu, băm, token, IP,
  id hay tên người khác (kể cả tên giảng viên của lớp mình). Theo phiên, không nhận id → không có IDOR.
- `export_my_data`: đếm lượt (≤ 3/ngày giờ VN, nguyên tử) → dựng tệp → nhật ký `account.export` (không nội dung).
  POST chứ không GET: GET không bao giờ ghi (T6.00).
- Chạy TUẦN TỰ (Atlas Free 100 thao tác/giây) — số lệnh đo ở `tests/test_export.py`.
"""

from datetime import datetime
from typing import Any

from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase

from app.allocation.lottery import ALGORITHM_VERSION, wish_canonical
from app.assistant import consent
from app.assistant.repo import DbRepo, view_message
from app.core.config import settings
from app.core.counters import hit, vn_day
from app.core.db import Doc
from app.core.result import ApiError, ok
from app.domain.datetime_vn import to_vn
from app.schemas.auth import CurrentUser
from app.services import notification_service, profile_service, timetable_service, transcript_service
from app.services.admin_common import audit
from app.services.preference_service import prefs_of, wish_courses

EXPORT_PER_DAY = 3
MAX_NOTIFICATIONS = 100
MAX_CONVERSATIONS = 20

EXPORT_LIMIT_MESSAGE = f"Bạn đã tải dữ liệu {EXPORT_PER_DAY} lần hôm nay. Vui lòng thử lại vào ngày mai."

_PROFILE_KEYS = {
    "Họ và tên": "fullName",
    "Tên đăng nhập": "username",
    "Vai trò": "role",
    "Mã sinh viên": "studentCode",
    "Ngành": "major",
    "Khóa": "cohort",
    "Lớp sinh hoạt": "className",
    "Tình trạng": "status",
}


def _vn(d: datetime | None) -> str | None:
    """ISO 8601 giờ Việt Nam ("2026-11-22T14:05:00+07:00") — người đọc được, máy đọc được."""
    return to_vn(d).isoformat(timespec="seconds") if d is not None else None


def _vn_js(value: str | None) -> str | None:
    """Chuỗi `iso_js` (UTC) của service đọc → giờ Việt Nam."""
    return _vn(datetime.fromisoformat(value)) if value else None


def _one(rows: list[Doc] | None) -> Doc:
    return rows[0] if rows else {}


async def _profile(db: AsyncDatabase[Doc], actor: CurrentUser, user_id: ObjectId) -> dict[str, str | None]:
    rows = await profile_service.get_my_profile(db, actor)
    out: dict[str, str | None] = {_PROFILE_KEYS[r["label"]]: r["value"] for r in rows if r["label"] in _PROFILE_KEYS}
    # Ngày sinh + email trường cấp của CHÍNH MÌNH (T11.03); địa chỉ nội bộ `.local` không phải email thật → bỏ
    user = await db["user"].find_one({"_id": user_id}, {"_id": 0, "dateOfBirth": 1, "email": 1}) or {}
    email = str(user.get("email") or "")
    out["dateOfBirth"] = user.get("dateOfBirth")
    out["email"] = email if email and not email.endswith(".local") else None
    return out


async def _timetable(db: AsyncDatabase[Doc], actor: CurrentUser, now: datetime) -> dict[str, Any] | None:
    data = await timetable_service.get_student_timetable(db, actor, now)
    if data is None:
        return None
    sem = data["semester"]
    return {
        "semester": {
            "code": sem["code"],
            "name": sem["name"],
            "startDate": _vn_js(sem["startDate"]),
            "endDate": _vn_js(sem["endDate"]),
        },
        "totalCredits": data["totalCredits"],
        "classes": [
            {
                "classCode": s["code"],
                "courseCode": s["courseCode"],
                "courseName": s["courseName"],
                "credits": s["credits"],
            }
            for s in data["sections"]
        ],
        "sessions": [
            {
                "courseCode": i["courseCode"],
                "courseName": i["title"],
                "place": i["subtitle"],  # "SE3005-01 · A.101"
                "dayOfWeek": i["dayOfWeek"],
                "startPeriod": i["startPeriod"],
                "endPeriod": i["endPeriod"],
                "weeks": i["weeks"],
            }
            for i in data["items"]
        ],
    }


def _lookup(source: str, field: str, project: list[str], name: str) -> Doc:
    return {
        "$lookup": {
            "from": source,
            "localField": field,
            "foreignField": "_id",
            "pipeline": [{"$project": {"_id": 0, **dict.fromkeys(project, 1)}}],
            "as": name,
        }
    }


async def _registrations(db: AsyncDatabase[Doc], collection: str, student_id: ObjectId) -> list[Doc]:
    """`enrollments` / `waitlistentries` của SV kèm mã học kỳ, học phần, lớp (1 lệnh)."""
    cursor = await db[collection].aggregate(
        [
            {"$match": {"studentId": student_id}},
            {"$sort": {"createdAt": -1, "_id": -1}},
            _lookup("semesters", "semesterId", ["code", "name"], "semester"),
            _lookup("courses", "courseId", ["code", "name", "credits"], "course"),
            _lookup("classsections", "classSectionId", ["code"], "section"),
        ]
    )
    return await cursor.to_list()


def _registration_view(r: Doc) -> dict[str, Any]:
    sem, course, section = _one(r["semester"]), _one(r["course"]), _one(r["section"])
    return {
        "semester": {"code": sem.get("code", "?"), "name": sem.get("name", "")},
        "courseCode": course.get("code", "?"),
        "courseName": course.get("name", ""),
        "classCode": section.get("code", "?"),
    }


async def _grades(db: AsyncDatabase[Doc], actor: CurrentUser) -> dict[str, Any]:
    data = await transcript_service.get_transcript(db, actor)
    if data is None:
        return {"summary": None, "semesters": []}
    s = data["summary"]

    def average(a: Any) -> dict[str, Any] | None:
        return {"gpa10": a["gpa10"], "gpa4": a["gpa4"], "credits": a["credits"]} if a else None

    return {
        "summary": {k: s[k] for k in ("gpa10", "gpa4", "creditsEarned", "rank", "failedPending")} if s else None,
        "semesters": [
            {
                "code": sem["code"],
                "name": sem["name"],
                "term": average(sem["term"]),
                "cumulative": average(sem["cumulative"]),
                "courses": [
                    {
                        k: c[k]
                        for k in (
                            "courseCode",
                            "courseName",
                            "credits",
                            "attendance",
                            "midterm",
                            "final",
                            "finalScore",
                            "letter",
                            "passed",
                            "locked",
                        )
                    }
                    for c in sem["courses"]
                ],
            }
            for sem in data["semesters"]
        ],
    }


def _message(m: Doc, now: datetime) -> dict[str, Any]:
    v = view_message(m, now, settings.ai_lock_ttl_s)
    out: dict[str, Any] = {"role": v["role"], "text": v["text"], "at": _vn(m.get("at"))}
    if v["role"] != "user":
        out["status"] = v["status"]
        rating = v["rating"]
        out["rating"] = {"value": rating.get("value"), "reason": rating.get("reason")} if rating else None
    return out


async def _assistant(db: AsyncDatabase[Doc], user_id: ObjectId, now: datetime) -> tuple[dict[str, Any], bool]:
    granted = await consent.get(db, user_id)
    convs = await DbRepo(db).export_owned(user_id, now, MAX_CONVERSATIONS + 1)
    return {
        "consent": {
            "version": granted.get("version"),
            "ageConfirmed": granted.get("ageConfirmed"),
            "grantedAt": _vn(granted.get("grantedAt")),
        }
        if granted
        else None,
        "conversations": [
            {
                "title": c.get("title", ""),
                "createdAt": _vn(c.get("createdAt")),
                "updatedAt": _vn(c.get("updatedAt")),
                "expiresAt": _vn(c.get("expiresAt")),
                "messages": [_message(m, now) for m in c.get("messages", [])],
            }
            for c in convs[:MAX_CONVERSATIONS]
        ],
    }, len(convs) > MAX_CONVERSATIONS


async def _preferences(db: AsyncDatabase[Doc], student_id: ObjectId) -> list[dict[str, Any]]:
    """Nguyện vọng (Gđ 12) — kèm `receiptFile` đúng dạng tệp biên nhận SV tải ở trình duyệt
    (mất tệp vẫn tự kiểm được)."""
    rows = await (
        await db["coursepreferences"].aggregate(
            [
                {"$match": {"studentId": student_id}},
                {"$sort": {"updatedAt": -1, "_id": -1}},
                _lookup("preferenceperiods", "periodId", ["name", "openAt", "closeAt"], "period"),
                {
                    "$lookup": {
                        "from": "courses",
                        "localField": "courses.courseId",
                        "foreignField": "_id",
                        "pipeline": [{"$project": {"code": 1, "name": 1}}],
                        "as": "courseDocs",
                    }
                },
            ]
        )
    ).to_list()
    section_ids = list({sid for r in rows for c in r.get("courses") or [] for sid in c.get("sectionIds") or []})
    codes = (
        {
            s["_id"]: s["code"]
            for s in await db["classsections"].find({"_id": {"$in": section_ids}}, {"code": 1}).to_list()
        }
        if section_ids
        else {}
    )
    out: list[dict[str, Any]] = []
    for r in rows:
        period = _one(r["period"])
        course_by = {c["_id"]: c for c in r["courseDocs"]}
        courses = wish_courses(r)
        prefs = prefs_of(r)
        out.append(
            {
                "period": {
                    "name": period.get("name", "?"),
                    "openAt": _vn(period.get("openAt")),
                    "closeAt": _vn(period.get("closeAt")),
                },
                "submittedAt": _vn(r.get("updatedAt")),
                "courses": [
                    {
                        "courseCode": course_by.get(c["courseId"], {}).get("code", "?"),
                        "courseName": course_by.get(c["courseId"], {}).get("name", ""),
                        "acceptedClasses": [codes.get(sid, "?") for sid in c.get("sectionIds") or []],
                    }
                    for c in r.get("courses") or []
                ],
                "prefs": prefs,
                "receiptFile": {
                    "version": ALGORITHM_VERSION,
                    "periodId": str(r["periodId"]),
                    "periodName": period.get("name", "?"),
                    "commitmentSeen": r["commitmentSeen"],
                    "nonce": r["nonce"],
                    "wishCanonical": wish_canonical(courses, prefs),
                    "receipt": r["receipt"],
                    "savedAt": _vn(r.get("updatedAt")),
                },
            }
        )
    return out


async def _allocation_results(db: AsyncDatabase[Doc], student_id: ObjectId) -> list[dict[str, Any]]:
    """Kết quả phân bổ — CHỈ lần chạy đã ghi xong (trước đó không lộ kết quả, kể cả cho chính SV)."""
    rows = await (
        await db["allocationresults"].aggregate(
            [
                {"$match": {"studentId": student_id}},
                {
                    "$lookup": {
                        "from": "allocationruns",
                        "localField": "runId",
                        "foreignField": "_id",
                        "pipeline": [{"$project": {"status": 1, "sections": 1, "receipts": 1}}],
                        "as": "run",
                    }
                },
                {"$match": {"run.status": "applied"}},
                _lookup("preferenceperiods", "periodId", ["name"], "period"),
                {
                    "$lookup": {
                        "from": "courses",
                        "localField": "input.courses.courseId",
                        "foreignField": "_id",
                        "pipeline": [{"$project": {"code": 1}}],
                        "as": "courseDocs",
                    }
                },
                {"$sort": {"createdAt": -1, "_id": -1}},
            ]
        )
    ).to_list()
    out: list[dict[str, Any]] = []
    for r in rows:
        run = _one(r["run"])
        code_of = {str(c["_id"]): c["code"] for c in r["courseDocs"]}
        section_of = {s["id"]: s["code"] for s in run.get("sections") or []}
        outcomes = {e["sectionId"]: e.get("outcome") for e in (r.get("apply") or {}).get("sections") or []}
        out.append(
            {
                "period": {"name": _one(r["period"]).get("name", "?")},
                "position": r.get("position"),
                "total": len(run.get("receipts") or []),
                "tier": r.get("tier"),
                "received": [
                    {
                        "courseCode": code_of.get(pk["courseId"], "?"),
                        "classCode": section_of.get(pk["sectionId"], "?"),
                        "outcome": outcomes.get(pk["sectionId"]),
                    }
                    for pk in r.get("picks") or []
                ],
                "notReceived": [
                    {"courseCode": code_of.get(u["courseId"], "?"), "reason": u["code"]}
                    for u in r.get("unassigned") or []
                ],
            }
        )
    return out


async def build_export(db: AsyncDatabase[Doc], actor: CurrentUser, now: datetime) -> dict[str, Any]:
    """Nội dung tệp — CHỈ ĐỌC."""
    user_id = ObjectId(actor["id"])
    profile = await _profile(db, actor, user_id)
    timetable = await _timetable(db, actor, now)
    student = await db["students"].find_one({"userId": user_id}, {"_id": 1})
    enrollments = await _registrations(db, "enrollments", student["_id"]) if student else []
    waitlist = await _registrations(db, "waitlistentries", student["_id"]) if student else []
    preferences = await _preferences(db, student["_id"]) if student else []
    allocation_results = await _allocation_results(db, student["_id"]) if student else []
    grades = await _grades(db, actor)
    notes = await notification_service.list_my_notifications(db, actor["id"], MAX_NOTIFICATIONS)
    total_notes = await db["notifications"].count_documents({"userId": user_id}, limit=MAX_NOTIFICATIONS + 1)
    assistant, more_conversations = await _assistant(db, user_id, now)
    tuition = await _tuition(db, student["_id"]) if student else {"payments": [], "refunds": []}
    return {
        "meta": {
            "site": "Ntt.site",
            "note": "Dữ liệu của bạn trên Ntt.site — cổng độc lập, không phải trang chính thức của "
            "Trường ĐH Nguyễn Tất Thành. Giờ Việt Nam.",
            "generatedAt": _vn(now),
            # true = có phần bị cắt (tối đa 100 thông báo mới nhất, 20 cuộc trò chuyện mới nhất)
            "truncated": total_notes > MAX_NOTIFICATIONS or more_conversations,
        },
        "profile": profile,
        "currentTimetable": timetable,
        "enrollments": [
            _registration_view(r) | {"credits": r["credits"], "registeredAt": _vn(r.get("createdAt"))}
            for r in enrollments
        ],
        "waitlist": [_registration_view(r) | {"joinedAt": _vn(r.get("createdAt"))} for r in waitlist],
        "preferences": preferences,
        "allocationResults": allocation_results,
        "grades": grades,
        "notifications": [
            {
                "type": n["type"],
                "title": n["title"],
                "body": n["body"],
                "read": n["read"],
                "createdAt": _vn_js(n["createdAt"]),
            }
            for n in notes["items"]
        ],
        "assistant": assistant,
        "tuition": tuition,
    }


async def _tuition(db: AsyncDatabase[Doc], student_id: ObjectId) -> dict[str, Any]:
    """Gđ 14: lệnh thanh toán (mã `HP…` — KHÔNG phải id nội bộ) + lần hoàn tay. Allowlist từng trường, giờ VN."""
    orders = await db["tuitionpayments"].find({"studentId": student_id}).sort("createdAt", 1).to_list()
    refunds = await db["tuitionrefunds"].find({"studentId": student_id}).sort("at", 1).to_list()
    return {
        "payments": [
            {
                "txnRef": o["txnRef"],
                "semester": o.get("semesterCode", ""),
                "amount": o["amount"],
                "status": o["status"],
                "createdAt": _vn(o.get("createdAt")),
                "paidAt": _vn(o.get("paidAt")) if o.get("paidAt") else None,
            }
            for o in orders
        ],
        "refunds": [{"amount": r["amount"], "at": _vn(r.get("at")), "note": r.get("note", "")} for r in refunds],
    }


async def export_my_data(db: AsyncDatabase[Doc], actor: CurrentUser, now: datetime) -> dict[str, Any]:
    day, day_end = vn_day(now)
    if not await hit(db, f"export:{actor['id']}:{day}", EXPORT_PER_DAY, day_end):
        raise ApiError(429, EXPORT_LIMIT_MESSAGE, "EXPORT_LIMIT")
    data = await build_export(db, actor, now)
    await db["auditlogs"].insert_one(audit(actor, "account.export", "Account", ObjectId(actor["id"]), {}))
    return ok(data)
