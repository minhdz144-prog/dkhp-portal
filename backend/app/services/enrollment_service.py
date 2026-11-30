"""NGHIỆP VỤ ĐĂNG KÝ / HỦY HỌC PHẦN + DANH SÁCH CHỜ (CLAUDE.md mục 6) — phần lõi của khóa luận.

Bản Python của `src/server/services/enrollment.service.ts` — giữ NGUYÊN thiết kế đã kiểm chứng:

Đăng ký (T3.07 — "giữ chỗ trước, transaction sau"):
  1. Ngoài transaction: đọc dữ liệu ít thay đổi → luật 1; chạy thử luật 2–6 để loại sớm (không giữ chỗ oan).
  2. GIỮ CHỖ: `find_one_and_update` có điều kiện `$expr enrolledCount < capacity`, `$inc +1` (luật 6 — đảm bảo thật).
     Thao tác đơn document, KHÔNG trong transaction → nhiều người tranh 1 lớp chỉ xếp hàng, không bị hủy vì
     WriteConflict (thiết kế cũ: 200 SV/50 chỗ mất 135 s — docs/kiem-thu-tai.md).
  3. TRONG transaction (`commit_with_held_seat`, TUẦN TỰ — không `asyncio.gather` trong 1 session):
     a. `$inc Student.enrollmentRevision` → tuần tự hóa thao tác của CÙNG 1 SV (chống write skew)
     b. đọc lại trạng thái lớp + các lớp đã đăng ký → luật 2–5 trên dữ liệu MỚI NHẤT
     c. tạo Enrollment (unique index chặn thêm luật 5 + bấm 2 lần)  d. AuditLog (luật 7)
  4. Transaction không thành → TRẢ CHỖ. Lỗi không rõ (vd. mất kết nối lúc commit) → chỉ trả chỗ khi CHẮC không có
     Enrollment (lệch về phía an toàn: thừa chỗ, không bao giờ vượt sĩ số → "Đồng bộ sĩ số").

⚠ Driver có thể CHẠY LẠI callback transaction (TransientTransactionError) → callback chỉ chứa thao tác DB trong session
(tự hoàn tác khi chạy lại). Giữ chỗ / trả chỗ / gửi thông báo nằm NGOÀI callback (Red Team R2).

BẤT BIẾN: count(Enrollment) ≤ enrolledCount ≤ capacity ở MỌI thời điểm.
Hủy: transaction xóa Enrollment + AuditLog, SAU commit: có người chờ → CHUYỂN chỗ cho người đầu hàng (T5.05),
không → trả chỗ.
"""

import asyncio
import logging
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any, Literal, cast

from bson import ObjectId
from pymongo import ReturnDocument
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.database import AsyncDatabase
from pymongo.errors import PyMongoError

from app.core.db import Doc, with_transaction
from app.core.result import err, ok
from app.rules import (
    CLASS_FULL_MESSAGE,
    BestScores,
    EnrolledSection,
    PeriodInfo,
    PrerequisiteRequirement,
    RuleViolation,
    SectionInfo,
    StudentInfo,
    build_best_scores,
    check_cancel_allowed,
    credit_status,
    evaluate_registration,
    pick_open_period,
)
from app.schemas.auth import CurrentUser
from app.schemas.common import to_object_id
from app.services.notification_service import notify

logger = logging.getLogger("lo_trinh")

WAITLIST_FULL_MESSAGE = "Lớp đã đủ sĩ số và đang có sinh viên chờ — bạn có thể vào danh sách chờ."
BUSY_REGISTER = "Hệ thống đang bận, chưa đăng ký được. Vui lòng thử lại sau ít phút."
MAX_PROMOTION_TRIES = 50


class RuleError(Exception):
    """Vi phạm luật phát hiện TRONG transaction → ném ra để hủy transaction; bắt lại bên ngoài."""

    def __init__(self, violation: RuleViolation) -> None:
        super().__init__(violation["message"])
        self.violation = violation


def _is_duplicate_key(e: BaseException) -> bool:
    return isinstance(e, PyMongoError) and getattr(e, "code", None) == 11000


def _dup_on_section(e: BaseException) -> bool:
    """E11000 trên index (studentId, classSectionId) — khác index (studentId, semesterId, courseId)."""
    details = getattr(e, "details", None) or {}
    key_pattern = details.get("keyPattern") or {}
    return "classSectionId" in key_pattern


def _timestamp() -> datetime:
    """Giờ thật cho createdAt/updatedAt (như `timestamps` của Mongoose) — cắt về mili giây như BSON lưu."""
    now = datetime.now(UTC)
    return now.replace(microsecond=now.microsecond // 1000 * 1000)


# ---------------------------------------------------------------- đọc dữ liệu


async def _find_student(db: AsyncDatabase[Doc], actor: CurrentUser) -> Doc | None:
    if actor["role"] != "student":
        return None
    user_id = to_object_id(actor["id"])
    if user_id is None:
        return None
    return await db["students"].find_one({"userId": user_id}, {"cohort": 1, "majorId": 1, "status": 1})


def _student_info(s: Doc) -> StudentInfo:
    return {
        "id": str(s["_id"]),
        "cohort": s["cohort"],
        "majorId": str(s["majorId"]),
        "status": s.get("status") or "dang-hoc",
    }


async def load_periods(
    db: AsyncDatabase[Doc], semester_id: ObjectId, session: AsyncClientSession | None = None
) -> list[PeriodInfo]:
    docs = await db["registrationperiods"].find({"semesterId": semester_id}, session=session).to_list()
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


async def load_enrolled(
    db: AsyncDatabase[Doc], student_id: ObjectId, semester_id: ObjectId, session: AsyncClientSession | None = None
) -> list[EnrolledSection]:
    """Các lớp SV đã đăng ký trong học kỳ — 1 lệnh aggregate + 2 $lookup (T4.04: Atlas Free giới hạn thao tác/giây)."""
    pipeline: list[Doc] = [
        {"$match": {"studentId": student_id, "semesterId": semester_id}},
        {
            "$lookup": {
                "from": "classsections",
                "localField": "classSectionId",
                "foreignField": "_id",
                "as": "sec",
                "pipeline": [{"$project": {"code": 1, "schedule": 1}}],
            }
        },
        {
            "$lookup": {
                "from": "courses",
                "localField": "courseId",
                "foreignField": "_id",
                "as": "course",
                "pipeline": [{"$project": {"name": 1}}],
            }
        },
        {"$project": {"classSectionId": 1, "courseId": 1, "credits": 1, "sec": 1, "course": 1}},
    ]
    cursor = await db["enrollments"].aggregate(pipeline, session=session)
    rows = await cursor.to_list()
    out: list[EnrolledSection] = []
    for e in rows:
        sec = e["sec"][0] if e["sec"] else {}
        course = e["course"][0] if e["course"] else {}
        out.append(
            {
                "classSectionId": str(e["classSectionId"]),
                "classCode": sec.get("code", "?"),
                "courseId": str(e["courseId"]),
                "courseName": course.get("name", ""),
                "credits": e["credits"],
                "schedule": [
                    {
                        "dayOfWeek": s["dayOfWeek"],
                        "startPeriod": s["startPeriod"],
                        "endPeriod": s["endPeriod"],
                        "weeks": list(s["weeks"]),
                    }
                    for s in sec.get("schedule", [])
                ],
            }
        )
    return out


@dataclass(frozen=True, slots=True)
class RegisterContext:
    """Dữ liệu ÍT THAY ĐỔI cần để đánh giá luật cho 1 (sinh viên, lớp) — đọc ngoài transaction."""

    student: Doc
    section: Doc
    course: Doc
    periods: list[PeriodInfo]
    prerequisites: list[PrerequisiteRequirement]
    scores: BestScores
    min_credits: int
    max_credits: int


def _requirement(p: Doc, prereq_by: dict[str, Doc]) -> PrerequisiteRequirement:
    """1 tiên quyết của học phần (`minScore` thiếu → 4, như bản TS)."""
    ref = prereq_by.get(str(p["courseId"]), {})
    min_score = p.get("minScore")
    return {
        "courseId": str(p["courseId"]),
        "code": str(ref.get("code", "?")),
        "name": str(ref.get("name", "")),
        "minScore": float(min_score) if min_score is not None else 4,
    }


async def load_register_context(
    db: AsyncDatabase[Doc], student: Doc, section_id: ObjectId
) -> RegisterContext | dict[str, Any]:
    section = await db["classsections"].find_one({"_id": section_id})
    if section is None:
        return err("Lớp học phần không tồn tại.", "NOT_FOUND")
    # Ngoài transaction → được chạy song song (như Promise.all của bản TS)
    course, semester, periods = await asyncio.gather(
        db["courses"].find_one({"_id": section["courseId"]}, {"code": 1, "name": 1, "credits": 1, "prerequisites": 1}),
        db["semesters"].find_one({"_id": section["semesterId"]}, {"minCredits": 1, "maxCredits": 1}),
        load_periods(db, section["semesterId"]),
    )
    if course is None or semester is None:
        return err("Dữ liệu lớp học phần không đầy đủ. Vui lòng báo Phòng Đào tạo.", "NOT_FOUND")

    prereqs: list[Doc] = list(course.get("prerequisites") or [])
    prereq_ids = [p["courseId"] for p in prereqs]
    # Không có tiên quyết → không truy vấn (T4.04: bớt 2 lệnh DB cho phần lớn học phần)
    if prereq_ids:
        prereq_courses, grades = await asyncio.gather(
            db["courses"].find({"_id": {"$in": prereq_ids}}, {"code": 1, "name": 1}).to_list(),
            db["grades"]
            .find({"studentId": student["_id"], "courseId": {"$in": prereq_ids}}, {"courseId": 1, "finalScore": 1})
            .to_list(),
        )
    else:
        prereq_courses, grades = [], []
    prereq_by = {str(c["_id"]): c for c in prereq_courses}
    requirements = [_requirement(p, prereq_by) for p in prereqs]
    scores = build_best_scores({"courseId": str(g["courseId"]), "finalScore": g.get("finalScore")} for g in grades)
    return RegisterContext(
        student=student,
        section=section,
        course=course,
        periods=periods,
        prerequisites=requirements,
        scores=scores,
        min_credits=semester["minCredits"],
        max_credits=semester["maxCredits"],
    )


def _section_info(ctx: RegisterContext, capacity: int, enrolled_count: int, status: str | None) -> SectionInfo:
    return {
        "id": str(ctx.section["_id"]),
        "code": ctx.section["code"],
        "courseId": str(ctx.course["_id"]),
        "courseCode": ctx.course["code"],
        "courseName": ctx.course["name"],
        "credits": ctx.course["credits"],
        "capacity": capacity,
        "enrolledCount": enrolled_count,
        "status": "cancelled" if status == "cancelled" else "open",
        "schedule": [
            {
                "dayOfWeek": s["dayOfWeek"],
                "startPeriod": s["startPeriod"],
                "endPeriod": s["endPeriod"],
                "weeks": list(s["weeks"]),
            }
            for s in ctx.section.get("schedule", [])
        ],
    }


def _limits(ctx: RegisterContext) -> Any:
    return {"minCredits": ctx.min_credits, "maxCredits": ctx.max_credits}


# ---------------------------------------------------------------- giữ chỗ / trả chỗ (NGOÀI transaction)


async def reserve_seat(db: AsyncDatabase[Doc], section_id: ObjectId) -> Doc | None:
    """Giữ 1 chỗ nguyên tử (luật 6): chỉ khi lớp mở và enrolledCount < capacity NGAY lúc ghi."""
    return await db["classsections"].find_one_and_update(
        {"_id": section_id, "status": "open", "$expr": {"$lt": ["$enrolledCount", "$capacity"]}},
        # $currentDate updatedAt: như `timestamps` của Mongoose — "Đồng bộ sĩ số" (TS) dựa vào updatedAt để biết lớp
        # đã yên ≥ 5 phút. THIẾU dòng này, lớp đang có người giữ chỗ trông như "yên" → bị hạ sĩ số → vượt sĩ số
        # (phát hiện bởi review T6.03; test: tests/enrollment test_seat_ops_bump_updated_at)
        {"$inc": {"enrolledCount": 1}, "$currentDate": {"updatedAt": True}},
        projection={"enrolledCount": 1, "capacity": 1},
        return_document=ReturnDocument.AFTER,
    )


async def release_seat(db: AsyncDatabase[Doc], section_id: ObjectId, where: str) -> None:
    """Trả 1 chỗ đã giữ. Điều kiện > 0 → không bao giờ âm. Lệnh này lỗi → thừa 1 chỗ (an toàn) → "Đồng bộ sĩ số"."""
    try:
        await db["classsections"].update_one(
            {"_id": section_id, "enrolledCount": {"$gt": 0}},
            {"$inc": {"enrolledCount": -1}, "$currentDate": {"updatedAt": True}},
        )
    except PyMongoError:
        logger.exception('[%s] Không trả được chỗ của lớp %s — cần "Đồng bộ sĩ số"', where, section_id)


# ---------------------------------------------------------------- transaction dùng chung (đăng ký + đôn chỗ)


async def commit_with_held_seat(
    db: AsyncDatabase[Doc],
    ctx: RegisterContext,
    held: Doc,
    actor_id: ObjectId,
    actor_role: Literal["student", "system"],
    action: Literal["enrollment.register", "enrollment.promote", "enrollment.allocate"],
    period_id: str,
) -> tuple[str, int]:
    """TRANSACTION — chỗ ĐÃ được giữ trước. Ném `RuleError` khi vi phạm luật 2–5; E11000/lỗi khác để bên gọi xử lý.

    Trả (enrollmentId, tổng tín chỉ sau khi đăng ký).
    """
    student, section, course = ctx.student, ctx.section, ctx.course

    async def callback(s: AsyncClientSession) -> tuple[str, int]:
        ts = _timestamp()
        # (a) tuần tự hóa theo SV — PHẢI là thao tác ghi đầu tiên (chống write skew khi 1 SV gửi song song)
        await db["students"].update_one(
            {"_id": student["_id"]},
            {"$inc": {"enrollmentRevision": 1}, "$currentDate": {"updatedAt": True}},
            session=s,
        )
        # (b) đọc lại TRONG session: trạng thái lớp (PĐT có thể vừa hủy lớp) + lớp đã đăng ký mới nhất
        fresh = await db["classsections"].find_one({"_id": section["_id"]}, {"status": 1}, session=s)
        if fresh is None:
            raise RuleError({"code": "CLASS_NOT_AVAILABLE", "message": "Lớp học phần không còn tồn tại."})
        enrolled = await load_enrolled(db, student["_id"], section["semesterId"], session=s)
        # (c) luật 2–5 trên dữ liệu mới nhất; luật 6 đã đạt nhờ chỗ đã giữ → seatHeld
        violations = evaluate_registration(
            {
                "section": _section_info(ctx, held["capacity"], held["enrolledCount"], fresh.get("status")),
                "prerequisites": ctx.prerequisites,
                "scores": ctx.scores,
                "enrolled": enrolled,
                "limits": _limits(ctx),
                "seatHeld": True,
            }
        )
        if violations:
            raise RuleError(violations[0])
        # (d) bản ghi đăng ký (unique index chặn thêm luật 5 + bấm 2 lần)
        res = await db["enrollments"].insert_one(
            {
                "studentId": student["_id"],
                "classSectionId": section["_id"],
                "semesterId": section["semesterId"],
                "courseId": course["_id"],
                "credits": course["credits"],
                "createdAt": ts,
                "updatedAt": ts,
            },
            session=s,
        )
        # Đã có lớp của học phần này → rời mọi hàng chờ của CÙNG học phần (T5.05)
        await db["waitlistentries"].delete_many(
            {"studentId": student["_id"], "semesterId": section["semesterId"], "courseId": course["_id"]}, session=s
        )
        # (e) LUẬT 7 — nhật ký trong cùng transaction với Enrollment
        await db["auditlogs"].insert_one(
            {
                "actorId": actor_id,
                "actorRole": actor_role,
                "action": action,
                "targetType": "ClassSection",
                "targetId": section["_id"],
                "metadata": {
                    "classCode": section["code"],
                    "courseCode": course["code"],
                    "periodId": period_id,
                    "enrolledCountAfter": held["enrolledCount"],
                    "capacity": held["capacity"],
                },
                "createdAt": ts,
            },
            session=s,
        )
        total = sum(e["credits"] for e in enrolled) + course["credits"]
        return str(res.inserted_id), total

    return await with_transaction(callback)


# ---------------------------------------------------------------- đăng ký


async def register_class(
    db: AsyncDatabase[Doc], actor: CurrentUser, class_section_id: str, now: datetime
) -> dict[str, Any]:
    section_id = to_object_id(class_section_id)
    if section_id is None:
        return err("Lớp học phần không tồn tại.", "NOT_FOUND")
    student = await _find_student(db, actor)
    if student is None:
        return err("Chỉ tài khoản sinh viên mới được đăng ký học phần.", "FORBIDDEN")
    loaded = await load_register_context(db, student, section_id)
    if not isinstance(loaded, RegisterContext):
        return loaded
    ctx = loaded
    section, course = ctx.section, ctx.course

    # LUẬT 1 — thời gian đợt + đối tượng
    picked = pick_open_period(ctx.periods, _student_info(student), now)
    if picked.get("ok") is False:
        fail = cast(Any, picked)
        return err(fail["message"], fail["code"])
    period_id = cast(PeriodInfo, picked)["id"]

    # (1) KIỂM TRA TRƯỚC — ngoài transaction: loại sớm đa số vi phạm để không "giữ chỗ oan"
    pre_enrolled = await load_enrolled(db, student["_id"], section["semesterId"])
    pre = evaluate_registration(
        {
            "section": _section_info(ctx, section["capacity"], section["enrolledCount"], section.get("status")),
            "prerequisites": ctx.prerequisites,
            "scores": ctx.scores,
            "enrolled": pre_enrolled,
            "limits": _limits(ctx),
        }
    )
    if pre:
        # Lớp đầy mà có hàng chờ → gợi ý vào hàng chờ (T5.05)
        if pre[0]["code"] == "CLASS_FULL" and await db["waitlistentries"].find_one(
            {"classSectionId": section_id}, {"_id": 1}
        ):
            return err(WAITLIST_FULL_MESSAGE, "CLASS_FULL")
        return err(pre[0]["message"], pre[0]["code"])

    # (1b) CÔNG BẰNG (T5.05): lớp còn người chờ → chỗ trống (nếu có) thuộc về hàng chờ; chỗ "kẹt" → đôn ngay
    if await db["waitlistentries"].find_one({"classSectionId": section_id}, {"_id": 1}):
        await fill_from_waitlist(db, section_id, seat_held=False, now=now)
        return err(WAITLIST_FULL_MESSAGE, "CLASS_FULL")

    # (2) GIỮ CHỖ — LUẬT 6 đảm bảo thật (nguyên tử, NGOÀI transaction)
    held = await reserve_seat(db, section_id)
    if held is None:
        return err(CLASS_FULL_MESSAGE, "CLASS_FULL")

    # (3) TRANSACTION — không thành → TRẢ CHỖ ở `finally`
    # Mặc định "unknown" (review T6.03): lỗi lọt qua mọi nhánh except (vd. asyncio.CancelledError lúc tắt máy chủ, đúng
    # lúc commit) → KHÔNG trả chỗ mù, chỉ trả khi chắc chắn không có Enrollment. "aborted" chỉ khi BIẾT transaction hủy.
    outcome: Literal["committed", "aborted", "unknown"] = "unknown"
    try:
        enrollment_id, total = await commit_with_held_seat(
            db, ctx, held, cast(ObjectId, to_object_id(actor["id"])), "student", "enrollment.register", period_id
        )
        outcome = "committed"
    except RuleError as e:
        outcome = "aborted"
        return err(e.violation["message"], e.violation["code"])
    except Exception as e:
        # Lưới an toàn ở tầng DB (khi kiểm tra trong code bị vượt qua theo cách nào đó)
        if _is_duplicate_key(e):
            outcome = "aborted"
            if _dup_on_section(e):
                return err("Bạn đã đăng ký lớp này rồi.", "ALREADY_ENROLLED")
            return err(
                f"Bạn đã đăng ký một lớp khác của học phần {course['code']} trong học kỳ này.", "DUPLICATE_COURSE"
            )
        logger.exception("[register_class]")
        return err(BUSY_REGISTER)
    finally:
        if outcome == "aborted":
            await release_seat(db, section_id, "register_class")
        elif outcome == "unknown":
            try:
                exists = await db["enrollments"].find_one(
                    {"studentId": student["_id"], "classSectionId": section_id}, {"_id": 1}
                )
            except PyMongoError:
                exists = True  # không đọc được → giữ nguyên (thừa 1 chỗ), KHÔNG trả chỗ mù
            if not exists:
                await release_seat(db, section_id, "register_class")

    status = credit_status(total, _limits(ctx))
    # Thông báo cá nhân (T4.07) — SAU commit, ngoài callback, "cố gắng hết sức"
    await notify(
        db,
        [actor["id"]],
        "enrollment.registered",
        f"Đã đăng ký lớp {section['code']}",
        now,
        body=f"{course['code']} {course['name']} · {course['credits']} tín chỉ. "
        f"Tổng {status['total']} tín chỉ trong học kỳ.",
        href="/sinh-vien/thoi-khoa-bieu",
    )
    return ok(
        {
            "enrollmentId": enrollment_id,
            "classCode": section["code"],
            "courseCode": course["code"],
            "totalCredits": status["total"],
            "minCredits": ctx.min_credits,
            "belowMinCredits": status["belowMin"],
        }
    )


# ---------------------------------------------------------------- DANH SÁCH CHỜ (T5.05)


async def fill_from_waitlist(
    db: AsyncDatabase[Doc], section_id: ObjectId, *, seat_held: bool, now: datetime
) -> dict[str, int]:
    """ĐÔN CHỖ từ danh sách chờ — "chuyển chỗ", không "trả chỗ".

    - `seat_held=True` (sau khi HỦY): chỗ của người hủy CHƯA trả → đưa thẳng cho người đầu hàng (không khe hở).
    - `seat_held=False` (tăng sĩ số / vừa vào hàng / đồng bộ): giữ 1 chỗ trống trước (nguyên tử) rồi mới đôn.
    Người đầu hàng lấy bằng `find_one_and_delete` (nguyên tử) → 2 lần hủy song song không đôn trùng 1 người.
    Người đó nay vi phạm luật → báo lý do, chuyển cho người kế. Hết người → trả chỗ.
    """
    waitlist = db["waitlistentries"]
    if not seat_held:
        if not await waitlist.find_one({"classSectionId": section_id}, {"_id": 1}):
            return {"promoted": 0}
        if await reserve_seat(db, section_id) is None:
            return {"promoted": 0}

    for _ in range(MAX_PROMOTION_TRIES):
        # Gđ 13 (review M2): lớp đã HỦY (đang dọn dở) → không rút ai khỏi hàng chờ — lượt dọn của PĐT gỡ họ kèm lý do +
        # nhật ký; chỗ đang giữ trả lại như hết người chờ (sau vòng lặp)
        state = await db["classsections"].find_one({"_id": section_id}, {"status": 1})
        if state is not None and state.get("status") == "cancelled":
            break
        head = await waitlist.find_one_and_delete({"classSectionId": section_id}, sort=[("createdAt", 1), ("_id", 1)])
        if head is None:
            break
        student = await db["students"].find_one({"_id": head["studentId"]}, {"cohort": 1, "majorId": 1, "status": 1})
        if student is None:
            continue
        loaded = await load_register_context(db, student, section_id)
        if not isinstance(loaded, RegisterContext):
            break
        ctx = loaded
        picked = pick_open_period(ctx.periods, _student_info(student), now)
        if picked.get("ok") is False:
            # Ngoài thời gian đăng ký → không đôn ai; trả người này về ĐÚNG vị trí cũ (giữ _id + createdAt)
            try:
                await waitlist.insert_one(head)
            except PyMongoError:
                pass
            break
        counts = await db["classsections"].find_one({"_id": section_id}, {"enrolledCount": 1, "capacity": 1}) or {}
        held = {"enrolledCount": counts.get("enrolledCount", 0), "capacity": counts.get("capacity", 0)}
        try:
            await commit_with_held_seat(
                db, ctx, held, head["userId"], "system", "enrollment.promote", cast(PeriodInfo, picked)["id"]
            )
        except Exception as e:
            if isinstance(e, RuleError) or _is_duplicate_key(e):
                reason = e.violation["message"] if isinstance(e, RuleError) else "Bạn đã có lớp khác của học phần này."
                await notify(
                    db,
                    [head["userId"]],
                    "waitlist.skipped",
                    f"Chưa xếp được vào lớp {ctx.section['code']}",
                    now,
                    body=f"Đến lượt bạn trong danh sách chờ nhưng không đăng ký được: {reason} "
                    "Bạn đã được đưa ra khỏi danh sách chờ.",
                    href="/sinh-vien/dang-ky-hoc-phan",
                )
                continue  # chỗ vẫn đang giữ → người kế
            # Lỗi không rõ: transaction CÓ THỂ đã ghi → có Enrollment thì coi như đã đôn; không thì trả người về hàng
            logger.exception("[fill_from_waitlist]")
            try:
                exists = await db["enrollments"].find_one(
                    {"studentId": student["_id"], "classSectionId": section_id}, {"_id": 1}
                )
            except PyMongoError:
                exists = True
            if exists:
                return {"promoted": 1}
            try:
                await waitlist.insert_one(head)
            except PyMongoError:
                pass
            break
        await notify(
            db,
            [head["userId"]],
            "enrollment.promoted",
            f"Đã được xếp vào lớp {ctx.section['code']}",
            now,
            body=f"Có người hủy đăng ký — bạn ở đầu danh sách chờ nên được đăng ký tự động "
            f"{ctx.course['code']} {ctx.course['name']}.",
            href="/sinh-vien/thoi-khoa-bieu",
        )
        return {"promoted": 1}

    await release_seat(db, section_id, "fill_from_waitlist")
    return {"promoted": 0}


async def _position(db: AsyncDatabase[Doc], entry: Doc) -> int:
    """Vị trí trong hàng = số người đến trước + 1 (thứ tự createdAt, rồi _id)."""
    ahead = await db["waitlistentries"].count_documents(
        {
            "classSectionId": entry["classSectionId"],
            "$or": [
                {"createdAt": {"$lt": entry["createdAt"]}},
                {"createdAt": entry["createdAt"], "_id": {"$lt": entry["_id"]}},
            ],
        }
    )
    return ahead + 1


async def join_waitlist(
    db: AsyncDatabase[Doc], actor: CurrentUser, class_section_id: str, now: datetime
) -> dict[str, Any]:
    """Vào danh sách chờ: chỉ khi lớp ĐẦY, trong thời gian đợt, và SV đạt luật 1–5 với lớp này."""
    section_id = to_object_id(class_section_id)
    if section_id is None:
        return err("Lớp học phần không tồn tại.", "NOT_FOUND")
    student = await _find_student(db, actor)
    if student is None:
        return err("Chỉ tài khoản sinh viên mới vào được danh sách chờ.", "FORBIDDEN")
    loaded = await load_register_context(db, student, section_id)
    if not isinstance(loaded, RegisterContext):
        return loaded
    ctx = loaded
    section = ctx.section

    picked = pick_open_period(ctx.periods, _student_info(student), now)
    if picked.get("ok") is False:
        fail = cast(Any, picked)
        return err(fail["message"], fail["code"])
    if section.get("status") == "cancelled":
        return err("Lớp học phần đã bị hủy.", "CLASS_NOT_AVAILABLE")
    has_queue = await db["waitlistentries"].find_one({"classSectionId": section_id}, {"_id": 1})
    if section["enrolledCount"] < section["capacity"] and not has_queue:
        return err("Lớp còn chỗ — hãy đăng ký trực tiếp.", "CLASS_NOT_FULL")

    # Luật 2–5 (luật 6 bỏ qua: lớp đầy là lý do vào hàng chờ) — để không xếp hàng vô ích
    enrolled = await load_enrolled(db, student["_id"], section["semesterId"])
    violations = evaluate_registration(
        {
            "section": _section_info(ctx, section["capacity"], section["enrolledCount"], section.get("status")),
            "prerequisites": ctx.prerequisites,
            "scores": ctx.scores,
            "enrolled": enrolled,
            "limits": _limits(ctx),
            "seatHeld": True,
        }
    )
    if violations:
        return err(violations[0]["message"], violations[0]["code"])

    user_id = cast(ObjectId, to_object_id(actor["id"]))
    try:
        ts = _timestamp()
        entry: Doc = {
            "studentId": student["_id"],
            "userId": user_id,
            "classSectionId": section_id,
            "semesterId": section["semesterId"],
            "courseId": ctx.course["_id"],
            "createdAt": ts,
        }
        res = await db["waitlistentries"].insert_one(entry)
        entry["_id"] = res.inserted_id
        # Gđ 13 — PĐT hủy lớp chen giữa lúc kiểm trạng thái (trên) và lúc chèn: đọc lại SAU khi chèn. Hủy = đổi trạng
        # thái (1) → gỡ hàng chờ (2); chèn trước (2) thì bị (2) gỡ, chèn sau (2) thì lần đọc này thấy "cancelled".
        fresh = await db["classsections"].find_one({"_id": section_id}, {"status": 1})
        if fresh is None or fresh.get("status") == "cancelled":
            try:
                await db["waitlistentries"].delete_one({"_id": entry["_id"]})
            except PyMongoError:  # mục mồ côi (nếu có) bị lượt dọn kế tiếp của lớp hủy gỡ
                logger.exception("[join_waitlist] không gỡ được mục chờ ở lớp vừa hủy")
            return err("Lớp học phần đã bị hủy.", "CLASS_NOT_AVAILABLE")
        await db["auditlogs"].insert_one(
            {
                "actorId": user_id,
                "actorRole": "student",
                "action": "waitlist.join",
                "targetType": "ClassSection",
                "targetId": section_id,
                "metadata": {"classCode": section["code"]},
                "createdAt": ts,
            }
        )
        # Chỗ vừa trống giữa lúc kiểm tra và lúc vào hàng → đôn ngay (có thể chính là SV này)
        await fill_from_waitlist(db, section_id, seat_held=False, now=now)
        if await db["enrollments"].find_one({"studentId": student["_id"], "classSectionId": section_id}, {"_id": 1}):
            return ok({"classCode": section["code"], "position": 0, "total": 0})
        position = await _position(db, entry)
        total = await db["waitlistentries"].count_documents({"classSectionId": section_id})
        return ok({"classCode": section["code"], "position": position, "total": total})
    except Exception as e:
        if _is_duplicate_key(e):
            if _dup_on_section(e):
                return err("Bạn đã ở trong danh sách chờ của lớp này.", "ALREADY_WAITING")
            return err(
                f"Bạn đang chờ một lớp khác của học phần {ctx.course['code']} — mỗi học phần chỉ chờ 1 lớp.",
                "ALREADY_WAITING",
            )
        logger.exception("[join_waitlist]")
        return err("Hệ thống đang bận, chưa vào được danh sách chờ. Vui lòng thử lại.")


async def leave_waitlist(db: AsyncDatabase[Doc], actor: CurrentUser, class_section_id: str) -> dict[str, Any]:
    """Rời danh sách chờ (chính SV)."""
    section_id = to_object_id(class_section_id)
    if section_id is None:
        return err("Lớp học phần không tồn tại.", "NOT_FOUND")
    student = await _find_student(db, actor)
    if student is None:
        return err("Chỉ tài khoản sinh viên mới dùng được danh sách chờ.", "FORBIDDEN")
    removed = await db["waitlistentries"].find_one_and_delete(
        {"studentId": student["_id"], "classSectionId": section_id}
    )
    if removed is None:
        return err("Bạn không ở trong danh sách chờ của lớp này.", "NOT_WAITING")
    section = await db["classsections"].find_one({"_id": section_id}, {"code": 1})
    code = section.get("code") if section else None
    await db["auditlogs"].insert_one(
        {
            "actorId": to_object_id(actor["id"]),
            "actorRole": "student",
            "action": "waitlist.leave",
            "targetType": "ClassSection",
            "targetId": removed["classSectionId"],
            "metadata": {"classCode": code},
            "createdAt": _timestamp(),
        }
    )
    return ok({"classCode": code or ""})


# ---------------------------------------------------------------- hủy đăng ký


async def cancel_enrollment(
    db: AsyncDatabase[Doc], actor: CurrentUser, class_section_id: str, now: datetime
) -> dict[str, Any]:
    """Hủy 1 lớp (trong hạn hủy): transaction xóa Enrollment + AuditLog → SAU commit chuyển/trả chỗ."""
    section_id = to_object_id(class_section_id)
    if section_id is None:
        return err("Lớp học phần không tồn tại.", "NOT_FOUND")
    student = await _find_student(db, actor)
    if student is None:
        return err("Chỉ tài khoản sinh viên mới được hủy đăng ký học phần.", "FORBIDDEN")
    section = await db["classsections"].find_one({"_id": section_id}, {"code": 1, "semesterId": 1})
    if section is None:
        return err("Lớp học phần không tồn tại.", "NOT_FOUND")
    semester, periods = await asyncio.gather(
        db["semesters"].find_one({"_id": section["semesterId"]}, {"minCredits": 1, "maxCredits": 1}),
        load_periods(db, section["semesterId"]),
    )
    window = check_cancel_allowed(periods, _student_info(student), now)
    if window["ok"] is False:
        return err(window["message"], window["code"])

    actor_id = to_object_id(actor["id"])

    async def callback(s: AsyncClientSession) -> int:
        await db["students"].update_one(
            {"_id": student["_id"]},
            {"$inc": {"enrollmentRevision": 1}, "$currentDate": {"updatedAt": True}},
            session=s,
        )
        removed = await db["enrollments"].find_one_and_delete(
            {"studentId": student["_id"], "classSectionId": section_id}, session=s
        )
        if removed is None:
            raise RuleError({"code": "NOT_ENROLLED", "message": "Bạn chưa đăng ký lớp này (có thể đã hủy trước đó)."})
        await db["auditlogs"].insert_one(
            {
                "actorId": actor_id,
                "actorRole": "student",
                "action": "enrollment.cancel",
                "targetType": "ClassSection",
                "targetId": section_id,
                "metadata": {
                    "classCode": section["code"],
                    "enrollmentId": str(removed["_id"]),
                    "registeredAt": removed.get("createdAt"),
                },
                "createdAt": _timestamp(),
            },
            session=s,
        )
        remaining = (
            await db["enrollments"]
            .find({"studentId": student["_id"], "semesterId": section["semesterId"]}, {"credits": 1}, session=s)
            .to_list()
        )
        return sum(e["credits"] for e in remaining)

    # "ĐÁNH DẤU BẬN" lớp TRƯỚC khi hủy (review T6.05): từ lúc transaction xóa Enrollment tới lúc chuyển/trả chỗ
    # sau commit, enrolledCount = số Enrollment + 1 mà lớp vẫn trông "yên" → "Đồng bộ sĩ số" có thể hạ sĩ số đúng
    # lúc đó, rồi bước trả chỗ hạ thêm 1 lần (count(Enrollment) > enrolledCount → vượt sĩ số được). Chạm `updatedAt`
    # → lớp không "yên" trong 5 phút + compare-and-set của đồng bộ (so cả `updatedAt`) hỏng nếu chạy xen.
    # Thao tác đơn document, NGOÀI transaction.
    await db["classsections"].update_one({"_id": section_id}, {"$currentDate": {"updatedAt": True}})
    try:
        total = await with_transaction(callback)
    except RuleError as e:
        return err(e.violation["message"], e.violation["code"])
    except Exception:
        logger.exception("[cancel_enrollment]")
        return err("Hệ thống đang bận, chưa hủy được. Vui lòng thử lại sau ít phút.")

    # SAU commit (sĩ số không bao giờ cập nhật trong transaction): có người chờ → CHUYỂN chỗ cho người đầu hàng;
    # không ai chờ → trả chỗ. Lỗi giữa chừng chỉ để thừa 1 chỗ, không vượt sĩ số.
    try:
        await fill_from_waitlist(db, section_id, seat_held=True, now=now)
    except Exception:
        logger.exception('[cancel_enrollment] đôn chỗ từ danh sách chờ lỗi — cần "Đồng bộ sĩ số"')

    min_credits = semester["minCredits"] if semester else 0
    below = f" — dưới mức tối thiểu {min_credits} tín chỉ" if total < min_credits else ""
    await notify(
        db,
        [actor["id"]],
        "enrollment.cancelled",
        f"Đã hủy đăng ký lớp {section['code']}",
        now,
        body=f"Còn {total} tín chỉ trong học kỳ{below}.",
        href="/sinh-vien/dang-ky-hoc-phan",
    )
    return ok(
        {
            "classCode": section["code"],
            "totalCredits": total,
            "minCredits": min_credits,
            "belowMinCredits": total < min_credits,
        }
    )
