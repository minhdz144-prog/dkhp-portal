"""HỦY LỚP HỌC PHẦN (Gđ 13) — `plans/261127-1640-huy-lop-hoc-phan/plan.md`.

HAI LỆNH (red team RT2, RT4):
1. `cancel_class_section` — CHỈ kiểm điều kiện + 1 transaction: đọc lại các đợt TRONG session → CAS
   `{status: "open", enrolledCount: <sĩ số lúc PĐT xem>}` (+ `$expr enrolledCount < minToOpen` nếu lý do "dưới tối
   thiểu") → `cancelled` + `cancellation` (lý do, ghi chú, ai, lúc nào) → AuditLog `admin.cancel_class` → thông báo GV.
   KHÔNG dọn SV.
2. `continue_cancel` — gọi lại được tới khi `done`, KHÔNG nhận lý do (đọc `cancellation` ĐÃ LƯU → tab cũ / gọi lại /
   hàng loạt không thể gửi lý do khác cho SV). Khóa thuê theo lớp (90 s, gia hạn mỗi bước) → (1) gỡ HÀNG CHỜ → (2) dọn
   từng Enrollment bằng transaction khóa theo SV (nhật ký + thông báo CÙNG transaction → đúng 1 lần) → trả 1 chỗ NGAY →
   (3) tự hồi phục chỗ rò → (4) đọc `enrolledCount` TRƯỚC rồi mới đếm Enrollment / hàng chờ.

VÌ SAO "XONG" LÀ THẬT XONG: Enrollment chỉ sinh ra khi CÓ chỗ đang giữ (`count(Enrollment) ≤ enrolledCount`); sau khi
lớp `cancelled`, cả 2 đường tăng sĩ số (`reserve_seat`, giữ chỗ phân bổ) đều đòi `status: "open"` ⇒ `enrolledCount`
không bao giờ tăng nữa. Lượt đăng ký dở dang (giữ chỗ TRƯỚC lúc hủy) vẫn nằm trong `enrolledCount` → chưa "xong" tới
khi nó ghi (bị dọn lượt sau) hoặc trả chỗ. ⇒ `enrolledCount == 0` dưới `cancelled` là trạng thái CUỐI. Khe hở duy
nhất không có `enrolledCount` che — vào hàng chờ — được vá trong `join_waitlist` (đọc lại trạng thái sau khi chèn).

⚠ Callback transaction chỉ chứa thao tác DB trong session (driver có thể chạy lại) — trả chỗ, đánh dấu bận nằm NGOÀI.
KHÔNG gọi `cancel_enrollment` của SV: nó kiểm hạn hủy của SV và CHUYỂN chỗ cho hàng chờ — sai cho lớp đã hủy.
"""

import logging
import secrets
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from bson import ObjectId
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.database import AsyncDatabase
from pymongo.errors import PyMongoError

from app.core.db import Doc, with_transaction
from app.core.result import err, ok
from app.domain.datetime_vn import format_date_vn, format_datetime_vn
from app.rules import StudentInfo, is_student_eligible
from app.rules.types import PeriodInfo, day_label
from app.schemas.admin import ClassCancelInput
from app.schemas.auth import CurrentUser
from app.schemas.common import iso_js, to_object_id
from app.services.admin_common import audit, timestamp
from app.services.allocation_service import has_active_preference, held_section_ids
from app.services.class_cancel_common import CLOSED_MARGIN, REASON_LABEL, blocking_periods, cancel_from, period_end
from app.services.enrollment_service import release_seat
from app.services.notification_service import notification_doc

logger = logging.getLogger("lo_trinh")

CANCEL_BUDGET_S = 10.0  # mỗi lượt gọi ≤ 10 s ở máy chủ (Next chờ 60 s cho thao tác ghi)
SWEEP_LEASE = timedelta(seconds=90)  # > 60 s ghi của Next; gia hạn sau mỗi bước
MAX_ALTERNATIVES = 3
STUDENT_HREF = "/sinh-vien/dang-ky-hoc-phan"
LECTURER_HREF = "/giang-vien/lop-hoc-phan"
SECTION_NOT_FOUND = "Lớp học phần không tồn tại hoặc đã bị xóa."
SWEEP_ERROR = "Hệ thống đang bận, chưa dọn xong lớp. Bấm «Tiếp tục hủy» sau ít phút."


# ---------------------------------------------------------------- cửa sổ thời gian


async def cancel_window(db: AsyncDatabase[Doc], semester: Doc, now: datetime) -> dict[str, Any]:
    """Hủy lớp được lúc này không (CÙNG điều kiện thời gian của lệnh 1) — trang dùng để hiện câu + tắt nút."""
    start = semester.get("startDate")
    if start is not None and now >= start:
        return {
            "allowed": False,
            "code": "SEMESTER_STARTED",
            "message": f"Học kỳ đã bắt đầu ({format_date_vn(start)}) — chỉ hủy lớp trước ngày bắt đầu học kỳ.",
            "fromAt": None,
        }
    periods = await db["registrationperiods"].find({"semesterId": semester["_id"]}).to_list()
    blocking = blocking_periods(periods, now)
    if blocking:
        return {
            "allowed": False,
            "code": "PERIOD_OPEN",
            "message": _period_message(blocking, now),
            "fromAt": iso_js(cancel_from(blocking)),
        }
    return {"allowed": True}


def _period_message(blocking: list[Doc], now: datetime) -> str:
    p = max(blocking, key=period_end)
    if now < p["openAt"]:
        state = f"sắp mở lúc {format_datetime_vn(p['openAt'])}"
    elif now < p["closeAt"]:
        state = "đang mở"
    elif now < period_end(p):
        state = "đã đóng đăng ký nhưng còn hạn hủy"
    else:
        state = "vừa đóng"
    return (
        f"Đợt «{p['name']}» {state} — chỉ hủy lớp khi mọi đợt đăng ký đã đóng ít nhất 5 phút và không đợt nào mở "
        f"trong 15 phút tới; hủy lớp được từ {format_datetime_vn(cancel_from(blocking))}."
    )


# ---------------------------------------------------------------- nội dung thông báo


def _periods_text(s: Doc) -> str:
    a, b = s["startPeriod"], s["endPeriod"]
    return f"tiết {a}" if a == b else f"tiết {a}–{b}"


def _slots(sec: Doc) -> str:
    return ", ".join(f"{day_label(s['dayOfWeek'])} {_periods_text(s)}" for s in sec.get("schedule") or [])


def _reason_tail(c: Doc) -> str:
    """Lý do (nhãn chọn sẵn) rồi ghi chú của PĐT ở CUỐI thân — văn bản của hệ thống luôn đứng trước (RT13)."""
    note = (c.get("note") or "").strip()
    tail = f"Lý do: {REASON_LABEL.get(c.get('reason') or '', 'Lý do khác')}."
    return f"{tail} Ghi chú của PĐT: «{note}»" if note else tail


def _course_line(course: Doc | None) -> str:
    return f"{course.get('code', '?')} {course.get('name', '')}." if course else "Học phần đã bị xóa."


@dataclass(frozen=True, slots=True)
class _Notice:
    """Phần chung của thông báo cho SV của 1 lớp — dựng 1 lần / lượt dọn. THỨ TỰ: việc cần làm → lý do → ghi chú."""

    code: str
    course_line: str
    alternatives: str
    tail: str
    periods: list[PeriodInfo]
    students: dict[ObjectId, Doc]

    def body(self, student: Doc | None, now: datetime) -> str:
        return f"{self.course_line} {self.alternatives} {self._next_period(student, now)} {self.tail}"

    def _next_period(self, student: Doc | None, now: datetime) -> str:
        if student is not None:
            info: StudentInfo = {
                "id": str(student["_id"]),
                "cohort": student.get("cohort", 0),
                "majorId": str(student.get("majorId")),
                "status": student.get("status") or "dang-hoc",
            }
            for p in self.periods:
                if not is_student_eligible(p, info):
                    continue
                if p["openAt"] <= now:
                    return f"Đợt «{p['name']}» đang mở tới {format_datetime_vn(p['closeAt'])}."
                return f"Đợt «{p['name']}» mở lúc {format_datetime_vn(p['openAt'])}."
        return "PĐT sẽ thông báo đợt đăng ký điều chỉnh."


async def _notice_context(db: AsyncDatabase[Doc], sec: Doc, c: Doc, now: datetime) -> _Notice:
    """Học phần · ≤ 3 lớp thay thế (CÒN MỞ, cùng HP + HK, còn chỗ; nhiều chỗ trước, rồi mã) · đợt sắp tới · hồ sơ SV
    (theo lô). Lớp thay thế chỉ lấy lớp `open` ⇒ hàng loạt 2 pha (đổi trạng thái CẢ LÔ trước) tự loại mọi lớp của lô."""
    course = await db["courses"].find_one({"_id": sec["courseId"]}, {"code": 1, "name": 1})
    others = (
        await db["classsections"]
        .find(
            {
                "semesterId": sec["semesterId"],
                "courseId": sec["courseId"],
                "status": "open",
                "_id": {"$ne": sec["_id"]},
                "$expr": {"$lt": ["$enrolledCount", "$capacity"]},
            },
            {"code": 1, "capacity": 1, "enrolledCount": 1, "schedule": 1},
        )
        .to_list()
    )
    others.sort(key=lambda o: (-(o["capacity"] - o["enrolledCount"]), o["code"]))
    picked = others[:MAX_ALTERNATIVES]
    if picked:
        listed = "; ".join(f"{o['code']} ({_slots(o)}, còn {o['capacity'] - o['enrolledCount']} chỗ)" for o in picked)
        alternatives = f"Lớp khác còn chỗ: {listed}."
    else:
        alternatives = "Hiện chưa có lớp khác còn chỗ."
    period_docs = (
        await db["registrationperiods"]
        .find({"semesterId": sec["semesterId"], "closeAt": {"$gt": now}})
        .sort("openAt", 1)
        .to_list()
    )
    periods: list[PeriodInfo] = [
        {
            "id": str(p["_id"]),
            "name": p["name"],
            "openAt": p["openAt"],
            "closeAt": p["closeAt"],
            "cancelDeadline": p.get("cancelDeadline"),
            "targetCohorts": list(p.get("targetCohorts") or []),
            "targetMajorIds": [str(m) for m in p.get("targetMajorIds") or []],
        }
        for p in period_docs
    ]
    ids = [
        e["studentId"] for e in await db["enrollments"].find({"classSectionId": sec["_id"]}, {"studentId": 1}).to_list()
    ]
    ids += [
        w["studentId"]
        for w in await db["waitlistentries"].find({"classSectionId": sec["_id"]}, {"studentId": 1}).to_list()
    ]
    profiles = (
        await db["students"]
        .find({"_id": {"$in": ids}}, {"userId": 1, "cohort": 1, "majorId": 1, "status": 1})
        .to_list()
        if ids
        else []
    )
    return _Notice(
        code=sec["code"],
        course_line=_course_line(course),
        alternatives=alternatives,
        tail=_reason_tail(c),
        periods=periods,
        students={s["_id"]: s for s in profiles},
    )


# ---------------------------------------------------------------- LỆNH 1: đổi trạng thái


async def cancel_class_section(
    db: AsyncDatabase[Doc], section_id: str, data: ClassCancelInput, actor: CurrentUser, now: datetime
) -> Doc:
    oid = to_object_id(section_id)
    sec = await db["classsections"].find_one({"_id": oid}) if oid else None
    if sec is None:
        return err(SECTION_NOT_FOUND, "NOT_FOUND")
    if sec.get("status") == "cancelled":
        return _already(sec)
    semester = await db["semesters"].find_one({"_id": sec["semesterId"]})
    if semester is None:
        return err("Học kỳ của lớp không tồn tại.", "NOT_FOUND")
    window = await cancel_window(db, semester, now)
    if window["allowed"] is not True:
        return err(window["message"], window["code"])
    if str(sec["_id"]) in await held_section_ids(db):
        return err(
            "Lớp đang giữ chỗ cho lần phân bổ nguyện vọng chưa ghi xong — ghi xong (hoặc dừng) lần phân bổ trước.",
            "RUN_APPLYING",
        )
    if await has_active_preference(db, sec["semesterId"]):
        return err(
            "Học kỳ còn đợt nguyện vọng chưa phân bổ xong — hoàn tất đợt nguyện vọng trước khi hủy lớp.",
            "PREFERENCE_ACTIVE",
        )
    scored = {"$or": [{k: {"$ne": None}} for k in ("attendance", "midterm", "final", "finalScore")]}
    if await db["grades"].find_one({"classSectionId": sec["_id"], **scored}, {"_id": 1}):
        return err("Lớp đã có điểm — không hủy được.", "HAS_GRADES")
    enrolled, min_to_open = sec["enrolledCount"], sec.get("minToOpen") or 0
    if data.expectedEnrolled != enrolled:
        return _stale(data.expectedEnrolled, enrolled)
    if enrolled > 0 and data.confirmCode != sec["code"]:
        return err(f"Gõ đúng mã lớp {sec['code']} để xác nhận hủy lớp đang có sinh viên.", "CONFIRM_MISMATCH")
    if data.reason == "below_min" and not enrolled < min_to_open:
        return _not_below(enrolled, min_to_open)

    lecturer = (
        await db["lecturers"].find_one({"_id": sec["lecturerId"]}, {"userId": 1}) if sec.get("lecturerId") else None
    )
    course = await db["courses"].find_one({"_id": sec["courseId"]}, {"code": 1, "name": 1})
    cancellation: Doc = {
        "reason": data.reason,
        "note": data.note,
        "at": now,
        "by": to_object_id(actor["id"]),
        "byUsername": actor["username"],
        "enrolledAt": enrolled,
        "capacity": sec["capacity"],
        "minToOpen": min_to_open,
        "sweepLock": None,
    }
    flt: Doc = {"_id": sec["_id"], "status": "open", "enrolledCount": data.expectedEnrolled}
    if data.reason == "below_min":  # nguyên tử: lúc ghi vẫn phải dưới tối thiểu (lỡ có SV vừa giữ chỗ)
        flt["$expr"] = {"$lt": ["$enrolledCount", "$minToOpen"]}
    meta = {
        "code": sec["code"],
        "reason": data.reason,
        "reasonLabel": REASON_LABEL[data.reason],
        "note": data.note,
        "enrolledAt": enrolled,
        "capacity": sec["capacity"],
        "minToOpen": min_to_open,
        "byUsername": actor["username"],
    }

    async def tx(s: AsyncClientSession) -> str:
        # đợt đọc lại TRONG session — PĐT vừa lưu/mở đợt ngay trước lúc này thì không hủy
        periods = await db["registrationperiods"].find({"semesterId": sec["semesterId"]}, session=s).to_list()
        if blocking_periods(periods, now):
            return "PERIOD_OPEN"
        res = await db["classsections"].update_one(
            flt,
            {"$set": {"status": "cancelled", "cancellation": cancellation}, "$currentDate": {"updatedAt": True}},
            session=s,
        )
        if res.matched_count == 0:
            return "STALE"
        await db["auditlogs"].insert_one(
            audit(actor, "admin.cancel_class", "ClassSection", sec["_id"], meta, timestamp()), session=s
        )
        if lecturer and lecturer.get("userId"):
            who = (
                f"{enrolled} sinh viên đã đăng ký sẽ nhận thông báo." if enrolled else "Lớp chưa có sinh viên đăng ký."
            )
            note = notification_doc(
                lecturer["userId"],
                "class.cancelled",
                f"Lớp {sec['code']} bạn phụ trách đã bị hủy",
                now,
                f"{_course_line(course)} {who} {_reason_tail(cancellation)}",
                LECTURER_HREF,
            )
            await db["notifications"].insert_one(note, session=s)
        return "OK"

    try:
        outcome = await with_transaction(tx)
    except PyMongoError:
        logger.exception("[cancel_class_section]")
        return err("Không hủy được lớp. Vui lòng thử lại.")
    if outcome == "PERIOD_OPEN":
        window = await cancel_window(db, semester, now)
        return err(window.get("message") or "Đợt đăng ký đang mở — chưa hủy lớp được.", "PERIOD_OPEN")
    if outcome == "STALE":
        fresh = await db["classsections"].find_one({"_id": sec["_id"]}) or {}
        if fresh.get("status") == "cancelled":
            return _already(fresh)
        if fresh.get("enrolledCount") != data.expectedEnrolled:
            return _stale(data.expectedEnrolled, fresh.get("enrolledCount", 0))
        return _not_below(fresh.get("enrolledCount", 0), fresh.get("minToOpen") or 0)
    logger.info(
        "[cancel_class_section] %s hủy lớp %s (%s, %d SV)", actor["username"], sec["code"], data.reason, enrolled
    )
    return ok({"classCode": sec["code"], "enrolledAt": enrolled})


def _already(sec: Doc) -> Doc:
    label = REASON_LABEL.get((sec.get("cancellation") or {}).get("reason") or "", "không rõ")
    return err(f"Lớp {sec['code']} đã bị hủy trước đó (lý do: {label}).", "ALREADY_CANCELLED")


def _stale(seen: int, now_count: int) -> Doc:
    return err(
        f"Sĩ số lớp đã thay đổi (lúc xem {seen}, hiện {now_count}) — tải lại trang rồi kiểm tra lại trước khi hủy.",
        "PREVIEW_STALE",
    )


def _not_below(enrolled: int, min_to_open: int) -> Doc:
    return err(
        f"Lớp có {enrolled} sinh viên, không dưới sĩ số tối thiểu {min_to_open} — chọn lý do khác nếu vẫn cần hủy.",
        "NOT_BELOW_MIN",
    )


# ---------------------------------------------------------------- LỆNH 2: dọn (gọi lại được)


async def continue_cancel(
    db: AsyncDatabase[Doc],
    section_id: str,
    actor: CurrentUser,
    now: datetime,
    *,
    budget_s: float = CANCEL_BUDGET_S,
    clock: Callable[[], float] = time.monotonic,
) -> Doc:
    oid = to_object_id(section_id)
    sec = await db["classsections"].find_one({"_id": oid}) if oid else None
    if sec is None:
        return err(SECTION_NOT_FOUND, "NOT_FOUND")
    if sec.get("status") != "cancelled":
        return err(f"Lớp {sec['code']} chưa bị hủy.", "NOT_CANCELLED")
    token = secrets.token_hex(16)
    t0 = clock()
    if not await _lease(db, sec["_id"], token, now):
        return ok(await _progress(db, sec, busy=True))
    try:
        return await _sweep(db, sec, actor, now, token, t0, budget_s, clock)
    finally:
        await _unlock(db, sec["_id"], token)


async def _lease(db: AsyncDatabase[Doc], sid: ObjectId, token: str, now: datetime) -> bool:
    """Khóa thuê theo lớp: chỉ 1 người dọn (2 tab / 2 PĐT bấm cùng lúc → người sau nhận `busy`). Quá hạn (tiến trình
    chết giữa chừng) → giành lại được. KHÔNG chạm `updatedAt` (không ảnh hưởng "Đồng bộ sĩ số")."""
    res = await db["classsections"].update_one(
        {
            "_id": sid,
            "status": "cancelled",
            "$or": [{"cancellation.sweepLock": None}, {"cancellation.sweepLock.at": {"$lt": now - SWEEP_LEASE}}],
        },
        {"$set": {"cancellation.sweepLock": {"token": token, "at": now}}},
    )
    return res.modified_count == 1


async def _renew(db: AsyncDatabase[Doc], sid: ObjectId, token: str, at: datetime) -> bool:
    res = await db["classsections"].update_one(
        {"_id": sid, "cancellation.sweepLock.token": token}, {"$set": {"cancellation.sweepLock.at": at}}
    )
    return res.matched_count == 1


async def _unlock(db: AsyncDatabase[Doc], sid: ObjectId, token: str) -> None:
    try:
        await db["classsections"].update_one(
            {"_id": sid, "cancellation.sweepLock.token": token}, {"$set": {"cancellation.sweepLock": None}}
        )
    except PyMongoError:
        logger.exception("[continue_cancel] không nhả được khóa dọn của lớp %s (tự hết hạn sau 90 s)", sid)


async def _mark_busy(db: AsyncDatabase[Doc], sid: ObjectId) -> None:
    """ "Đánh dấu bận" NGAY trước 1 lần xóa thật (như hủy đăng ký — T6.05): từ lúc xóa Enrollment tới lúc trả chỗ,
    `enrolledCount` = số Enrollment + 1 → "Đồng bộ sĩ số" chạy xen sẽ trừ 2 lần. Lượt không có gì để xóa KHÔNG chạm
    `updatedAt` (red team RT7)."""
    await db["classsections"].update_one({"_id": sid}, {"$currentDate": {"updatedAt": True}})


async def _sweep(
    db: AsyncDatabase[Doc],
    sec: Doc,
    actor: CurrentUser,
    now: datetime,
    token: str,
    t0: float,
    budget_s: float,
    clock: Callable[[], float],
) -> Doc:
    sid = sec["_id"]
    c: Doc = sec["cancellation"]  # LÝ DO / GHI CHÚ chỉ lấy từ đây — KHÔNG từ request (RT2)
    deadline = t0 + budget_s
    slowest = 0.0
    steps = 0
    removed = waiting_removed = 0

    def out_of_time() -> bool:
        # lượt nào cũng chạy ≥ 1 bước; sau đó chỉ bắt đầu bước mới nếu dự báo (bước chậm nhất × 1,5) còn kịp hạn
        return steps > 0 and clock() + slowest * 1.5 > deadline

    async def step_done(began: float) -> bool:
        nonlocal steps, slowest
        steps += 1
        slowest = max(slowest, clock() - began)
        return await _renew(db, sid, token, now + timedelta(seconds=clock() - t0))

    try:
        notice = await _notice_context(db, sec, c, now)
        # (1) HÀNG CHỜ trước: người chờ không giữ chỗ nào, gỡ xong thì không ai còn "đợi" lớp đã hủy
        queue = await db["waitlistentries"].find({"classSectionId": sid}).sort([("createdAt", 1), ("_id", 1)]).to_list()
        for entry in queue:
            if out_of_time():
                return ok(await _progress(db, sec, removed=removed, waiting_removed=waiting_removed))
            began = clock()
            waiting_removed += await _drop_waiting(db, entry, sec, c, notice, actor, now)
            if not await step_done(began):
                return ok(await _progress(db, sec, busy=True, removed=removed, waiting_removed=waiting_removed))
        # (2) từng Enrollment: transaction khóa theo SV → trả 1 chỗ NGAY sau commit (như hủy đăng ký của SV)
        enrollments = await db["enrollments"].find({"classSectionId": sid}).sort("_id", 1).to_list()
        for e in enrollments:
            if out_of_time():
                return ok(await _progress(db, sec, removed=removed, waiting_removed=waiting_removed))
            began = clock()
            await _mark_busy(db, sid)
            if await _drop_enrollment(db, e, sec, c, notice, actor, now):
                removed += 1
                await release_seat(db, sid, "class.cancel")
            if not await step_done(began):
                return ok(await _progress(db, sec, busy=True, removed=removed, waiting_removed=waiting_removed))
        # (3) tự hồi phục chỗ rò (tiến trình chết giữa lúc giữ và trả chỗ)
        healed = await _self_heal(db, sec, c, now)
    except Exception:
        logger.exception("[continue_cancel] lỗi khi dọn lớp %s", sec["code"])
        return err(SWEEP_ERROR, "SWEEP_ERROR")
    return ok(await _progress(db, sec, removed=removed, waiting_removed=waiting_removed, healed=healed))


async def _profile(db: AsyncDatabase[Doc], notice: _Notice, student_id: ObjectId) -> Doc | None:
    """Hồ sơ SV chụp đầu lượt; Enrollment của lượt đăng ký dở dang ghi SAU lúc chụp → đọc riêng (review L2: không để SV
    bị hủy đăng ký mà không nhận thông báo)."""
    found = notice.students.get(student_id)
    if found is None:
        fields = {"userId": 1, "cohort": 1, "majorId": 1, "status": 1}
        found = await db["students"].find_one({"_id": student_id}, fields)
    return found


async def _drop_waiting(
    db: AsyncDatabase[Doc], entry: Doc, sec: Doc, c: Doc, notice: _Notice, actor: CurrentUser, now: datetime
) -> int:
    student = await _profile(db, notice, entry["studentId"])

    async def callback(s: AsyncClientSession) -> int:
        removed = await db["waitlistentries"].find_one_and_delete({"_id": entry["_id"]}, session=s)
        if removed is None:
            return 0
        await db["auditlogs"].insert_one(
            {
                "actorId": to_object_id(actor["id"]),
                "actorRole": "admin",
                "action": "waitlist.leave",
                "targetType": "ClassSection",
                "targetId": sec["_id"],
                "metadata": {"classCode": sec["code"], "by": "class.cancel", "reason": c.get("reason")},
                "createdAt": timestamp(),
            },
            session=s,
        )
        user_id = removed.get("userId") or (student or {}).get("userId")
        if user_id:
            title = f"Lớp {sec['code']} bạn đang chờ đã bị hủy"
            doc = notification_doc(user_id, "class.cancelled", title, now, notice.body(student, now), STUDENT_HREF)
            await db["notifications"].insert_one(doc, session=s)
        return 1

    return await with_transaction(callback)


async def _drop_enrollment(
    db: AsyncDatabase[Doc], e: Doc, sec: Doc, c: Doc, notice: _Notice, actor: CurrentUser, now: datetime
) -> int:
    """1 SV = 1 transaction, CÙNG THỨ TỰ với hủy đăng ký của SV: (a) `$inc enrollmentRevision` (ghi ĐẦU TIÊN — tuần tự
    hóa với mọi thao tác khác của SV đó) → (b) xóa đúng Enrollment → (c) AuditLog (luật 7) → (d) thông báo. Không gộp
    nhiều SV vào 1 transaction (mất khóa theo SV + transaction dài dễ WriteConflict)."""
    student = await _profile(db, notice, e["studentId"])

    async def callback(s: AsyncClientSession) -> int:
        await db["students"].update_one(
            {"_id": e["studentId"]},
            {"$inc": {"enrollmentRevision": 1}, "$currentDate": {"updatedAt": True}},
            session=s,
        )
        removed = await db["enrollments"].find_one_and_delete(
            {"_id": e["_id"], "classSectionId": sec["_id"]}, session=s
        )
        if removed is None:
            return 0
        await db["auditlogs"].insert_one(
            {
                "actorId": to_object_id(actor["id"]),
                "actorRole": "admin",
                "action": "enrollment.cancel",
                "targetType": "ClassSection",
                "targetId": sec["_id"],
                "metadata": {
                    "classCode": sec["code"],
                    "enrollmentId": str(removed["_id"]),
                    "registeredAt": removed.get("createdAt"),
                    "by": "class.cancel",
                    "reason": c.get("reason"),
                },
                "createdAt": timestamp(),
            },
            session=s,
        )
        if student is not None and student.get("userId"):
            title = f"Lớp {sec['code']} đã bị hủy"
            doc = notification_doc(
                student["userId"], "class.cancelled", title, now, notice.body(student, now), STUDENT_HREF
            )
            await db["notifications"].insert_one(doc, session=s)
        return 1

    return await with_transaction(callback)


async def _self_heal(db: AsyncDatabase[Doc], sec: Doc, c: Doc, now: datetime) -> bool:
    """0 Enrollment ∧ 0 người chờ mà `enrolledCount > 0` = chỗ RÒ (tiến trình chết giữa lúc giữ và trả chỗ). Chỉ hạ về 0
    khi đã ≥ 5′ kể từ lúc hủy: sau khi hủy không ai giữ thêm được; lượt giữ TRƯỚC lúc hủy kết thúc trong ≤ 120 s (thử
    lại của transaction); `release_seat` muộn tự vô hại (điều kiện `> 0`). Tính từ `cancellation.at`, KHÔNG từ
    `updatedAt` (mỗi lượt dọn chạm `updatedAt` sẽ đẩy lùi mãi — RT7)."""
    if now < c["at"] + CLOSED_MARGIN:
        return False
    fresh = await db["classsections"].find_one({"_id": sec["_id"]}, {"enrolledCount": 1})
    held = (fresh or {}).get("enrolledCount", 0)
    if held <= 0:
        return False
    if await db["enrollments"].find_one({"classSectionId": sec["_id"]}, {"_id": 1}):
        return False
    if await db["waitlistentries"].find_one({"classSectionId": sec["_id"]}, {"_id": 1}):
        return False
    res = await db["classsections"].update_one(
        {"_id": sec["_id"], "status": "cancelled", "enrolledCount": held},
        {"$set": {"enrolledCount": 0}, "$currentDate": {"updatedAt": True}},
    )
    if res.modified_count:
        logger.warning("[continue_cancel] thu hồi %d chỗ rò của lớp đã hủy %s", held, sec["code"])
        return True
    return False


async def _progress(
    db: AsyncDatabase[Doc],
    sec: Doc,
    *,
    busy: bool = False,
    removed: int = 0,
    waiting_removed: int = 0,
    healed: bool = False,
) -> dict[str, Any]:
    """Đọc `enrolledCount` TRƯỚC rồi mới đếm Enrollment / hàng chờ: chèn lại hàng chờ (đôn chỗ lỗi) và Enrollment muộn
    chỉ xảy ra khi CÒN chỗ giữ → đọc sĩ số = 0 trước thì mọi bản ghi như vậy đã có trước lúc đếm."""
    fresh = await db["classsections"].find_one({"_id": sec["_id"]}, {"enrolledCount": 1})
    held = (fresh or {}).get("enrolledCount", 0)
    remaining = await db["enrollments"].count_documents({"classSectionId": sec["_id"]})
    waiting = await db["waitlistentries"].count_documents({"classSectionId": sec["_id"]})
    return {
        "classCode": sec["code"],
        "enrolledAt": (sec.get("cancellation") or {}).get("enrolledAt", 0),
        "done": held == 0 and remaining == 0 and waiting == 0,
        "busy": busy,
        "removed": removed,
        "waitingRemoved": waiting_removed,
        "remaining": remaining,
        "waiting": waiting,
        "heldSeats": max(0, held - remaining),
        "healed": healed,
    }
