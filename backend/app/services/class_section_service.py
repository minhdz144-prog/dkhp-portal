"""LỚP HỌC PHẦN (quản trị) — bản Python của `class-section.service.ts`. T6.04 gói D: phần ĐỌC; T6.05 gói B: GHI
(lưu lớp — chặn trùng giờ GV/phòng, giảm sĩ số có điều kiện, tăng sĩ số → đôn hàng chờ; xóa lớp; đồng bộ sĩ số).
"""

import asyncio
import logging
from datetime import datetime, timedelta
from typing import Any

from bson import ObjectId
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.database import AsyncDatabase
from pymongo.errors import PyMongoError

from app.core.db import Doc, with_transaction
from app.core.result import err, ok
from app.rules.schedule_conflict import format_overlap_periods, slots_conflict
from app.rules.types import day_label
from app.schemas.admin import ClassSectionInput
from app.schemas.auth import CurrentUser
from app.schemas.common import iso_js, paginated, regex_ci, to_object_id
from app.services.admin_common import audit, is_duplicate_key, timestamp
from app.services.allocation_service import held_section_ids
from app.services.class_cancel_common import REASON_LABEL
from app.services.enrollment_service import fill_from_waitlist
from app.services.timetable_service import lecturer_name

logger = logging.getLogger("lo_trinh")


async def resolve_semester_id(db: AsyncDatabase[Doc], semester_id: str | None) -> str | None:
    """Học kỳ đang xem: theo tham số, mặc định học kỳ hiện tại, nếu không có thì học kỳ mới nhất."""
    oid = to_object_id(semester_id)
    if oid is not None and await db["semesters"].find_one({"_id": oid}, {"_id": 1}):
        return semester_id
    current = await db["semesters"].find_one({"isCurrent": True}, {"_id": 1}) or await db["semesters"].find_one(
        {}, {"_id": 1}, sort=[("startDate", -1)]
    )
    return str(current["_id"]) if current else None


# Gđ 13 — lọc danh sách: lớp mở DƯỚI tối thiểu (ứng viên hủy hàng loạt) · lớp đã hủy
VIEW_FILTERS: dict[str, Doc] = {
    "all": {},
    "below_min": {"status": "open", "$expr": {"$lt": ["$enrolledCount", "$minToOpen"]}},
    "cancelled": {"status": "cancelled"},
}
CLASS_CANCELLED = "CLASS_CANCELLED"


async def list_class_sections(
    db: AsyncDatabase[Doc], semester_id: ObjectId, q: str, page: int, page_size: int, *, view: str = "all"
) -> dict[str, Any]:
    flt: Doc = {"semesterId": semester_id, **VIEW_FILTERS.get(view, {})}
    if q:
        course_ids = [
            c["_id"]
            for c in await db["courses"]
            .find({"$or": [{"code": regex_ci(q)}, {"name": regex_ci(q)}]}, {"_id": 1})
            .to_list()
        ]
        flt["$or"] = [{"code": regex_ci(q)}, {"courseId": {"$in": course_ids}}]
    total, docs = await asyncio.gather(
        db["classsections"].count_documents(flt),
        db["classsections"].find(flt).sort("code", 1).skip((page - 1) * page_size).limit(page_size).to_list(),
    )

    async def waits() -> list[Doc]:
        pipeline: list[Doc] = [
            {"$match": {"classSectionId": {"$in": [d["_id"] for d in docs]}}},
            {"$group": {"_id": "$classSectionId", "n": {"$sum": 1}}},
        ]
        return await (await db["waitlistentries"].aggregate(pipeline)).to_list()

    courses, lecturers, wait_rows = await asyncio.gather(
        db["courses"]
        .find({"_id": {"$in": [d["courseId"] for d in docs]}}, {"code": 1, "name": 1, "credits": 1})
        .to_list(),
        db["lecturers"]
        .find(
            {"_id": {"$in": [d["lecturerId"] for d in docs if d.get("lecturerId")]}},
            {"fullName": 1, "academicTitle": 1},
        )
        .to_list(),
        waits(),
    )
    wait_by = {str(w["_id"]): w["n"] for w in wait_rows}
    course_by = {str(c["_id"]): c for c in courses}
    lecturer_by = {str(lec["_id"]): lecturer_name(lec) for lec in lecturers}

    def row(d: Doc) -> dict[str, Any]:
        course = course_by.get(str(d["courseId"])) or {}
        out = {
            "id": str(d["_id"]),
            "code": d["code"],
            "semesterId": str(d["semesterId"]),
            "courseId": str(d["courseId"]),
            "courseCode": course.get("code", "?"),
            "courseName": course.get("name", ""),
            "credits": course.get("credits", 0),
            "lecturerId": str(d["lecturerId"]) if d.get("lecturerId") else None,
            "lecturerName": lecturer_by.get(str(d["lecturerId"])) if d.get("lecturerId") else None,
            "capacity": d["capacity"],
            "enrolledCount": d["enrolledCount"],
            "minToOpen": d.get("minToOpen") or 0,
            "status": "cancelled" if d.get("status") == "cancelled" else "open",
            "schedule": [
                {
                    "dayOfWeek": s["dayOfWeek"],
                    "startPeriod": s["startPeriod"],
                    "endPeriod": s["endPeriod"],
                    "weeks": list(s["weeks"]),
                    "room": s.get("room") or "",
                }
                for s in d.get("schedule", [])
            ],
            "waitingCount": wait_by.get(str(d["_id"]), 0),
        }
        if d.get("status") == "cancelled":
            # khóa MỚI chỉ ở lớp đã hủy → golden `listClassSections*.json` (không lớp nào hủy) giữ nguyên
            c = d.get("cancellation") or {}
            out["cancellation"] = {
                "reason": c.get("reason"),
                "reasonLabel": REASON_LABEL.get(c.get("reason") or "", "Không rõ"),
                "note": c.get("note") or "",
                "at": iso_js(c["at"]) if c.get("at") else None,
                "byUsername": c.get("byUsername"),
            }
            out["pending"] = d["enrolledCount"] > 0 or out["waitingCount"] > 0  # "đang hủy dở"
        return out

    return paginated([row(d) for d in docs], total, page, page_size)


async def list_lecturer_options(db: AsyncDatabase[Doc]) -> list[dict[str, str]]:
    docs = (
        await db["lecturers"]
        .find({}, {"lecturerCode": 1, "fullName": 1, "academicTitle": 1})
        .sort("lecturerCode", 1)
        .to_list()
    )
    return [{"id": str(lec["_id"]), "code": lec["lecturerCode"], "name": lecturer_name(lec)} for lec in docs]


# ---------------------------------------------------------------- T6.05 gói B: GHI

SECTION_NOT_FOUND = "Lớp học phần không tồn tại hoặc đã bị xóa."
# Lớp phải "yên" (không giữ/trả chỗ) ít nhất bằng khoảng này mới được hạ sĩ số — dài hơn hẳn thời gian tối đa
# của 1 transaction đăng ký (driver thử lại tối đa 120 giây) → không đụng chỗ đang được giữ hợp lệ.
RECONCILE_QUIET = timedelta(minutes=5)


def _times(schedule: list[Doc]) -> list[tuple[int, int, int, tuple[int, ...]]]:
    """Phần LỊCH của các buổi (bỏ phòng — đổi phòng không ảnh hưởng trùng lịch)."""
    return sorted((s["dayOfWeek"], s["startPeriod"], s["endPeriod"], tuple(s["weeks"])) for s in schedule)


def _slots(data: ClassSectionInput) -> list[Doc]:
    # Phòng viết hoa TRƯỚC khi so trùng (bản TS truy vấn bằng tên phòng chưa viết hoa → "z.999" không thấy "Z.999")
    return [{**s.model_dump(), "room": s.room.upper()} for s in data.schedule]


async def find_resource_conflict(
    db: AsyncDatabase[Doc], section_id: ObjectId | None, data: ClassSectionInput, slots: list[Doc]
) -> str | None:
    """Trùng giờ GIẢNG VIÊN hoặc PHÒNG với lớp KHÁC đang mở trong cùng học kỳ (dùng lại `slots_conflict` của luật 3)."""
    rooms = [s["room"] for s in slots if s["room"]]
    lecturer = ObjectId(data.lecturerId) if data.lecturerId else None
    either: list[Doc] = []
    if lecturer is not None:
        either.append({"lecturerId": lecturer})
    if rooms:
        either.append({"schedule.room": {"$in": rooms}})
    if not either:
        return None
    flt: Doc = {"semesterId": ObjectId(data.semesterId), "status": "open", "$or": either}
    if section_id is not None:
        flt["_id"] = {"$ne": section_id}
    others = await db["classsections"].find(flt, {"code": 1, "lecturerId": 1, "schedule": 1}).to_list()
    for other in others:
        for mine in slots:
            for theirs in other.get("schedule") or []:
                if not slots_conflict(mine, theirs):  # type: ignore[arg-type]  # dict có đủ khóa của Slot
                    continue
                when = f"{day_label(mine['dayOfWeek'])}, {format_overlap_periods(mine, theirs)}"  # type: ignore[arg-type]
                if lecturer is not None and other.get("lecturerId") == lecturer:
                    return f"Giảng viên đã dạy lớp {other['code']} vào {when}."
                if mine["room"] and theirs.get("room") and mine["room"] == str(theirs["room"]).upper():
                    return f"Phòng {mine['room']} đã có lớp {other['code']} vào {when}."
    return None


async def promote_seats(db: AsyncDatabase[Doc], section_id: ObjectId, seats: int, now: datetime) -> int:
    """Đôn tối đa `seats` người từ danh sách chờ (lớp vừa có thêm chỗ). Lỗi KHÔNG làm hỏng thao tác chính."""
    promoted = 0
    for _ in range(seats):
        try:
            r = await fill_from_waitlist(db, section_id, seat_held=False, now=now)
        except Exception:  # như bản TS: lỗi bất kỳ sau commit không được biến thao tác đã lưu thành lỗi 500
            logger.exception("[promote_seats]")
            break
        if r["promoted"] == 0:
            break
        promoted += r["promoted"]
    return promoted


async def save_class_section(
    db: AsyncDatabase[Doc], section_id: str | None, data: ClassSectionInput, actor: CurrentUser, now: datetime
) -> Doc:
    target = ObjectId() if section_id is None else to_object_id(section_id)
    if target is None:
        return err("Lớp học phần không tồn tại.", "NOT_FOUND")
    semester, course, lecturer_ok = await asyncio.gather(
        db["semesters"].find_one({"_id": ObjectId(data.semesterId)}, {"_id": 1}),
        db["courses"].find_one({"_id": ObjectId(data.courseId)}, {"code": 1}),
        _lecturer_exists(db, data.lecturerId),
    )
    if semester is None:
        return err("Học kỳ không tồn tại.", "INVALID_REFERENCE")
    if course is None:
        return err("Học phần không tồn tại.", "INVALID_REFERENCE")
    if not lecturer_ok:
        return err("Giảng viên không tồn tại.", "INVALID_REFERENCE")
    if not data.code.startswith(f"{course['code']}-"):
        return err(f"Mã lớp phải bắt đầu bằng mã học phần, ví dụ {course['code']}-01.", "VALIDATION")
    if section_id and await db["classsections"].find_one({"_id": target, "status": "cancelled"}, {"_id": 1}):
        return err("Lớp đã hủy — không sửa được.", CLASS_CANCELLED)

    slots = _slots(data)
    conflict = await find_resource_conflict(db, target if section_id else None, data, slots)
    if conflict:
        return err(conflict, "RESOURCE_CONFLICT")

    doc: Doc = {
        "semesterId": ObjectId(data.semesterId),
        "courseId": course["_id"],
        "code": data.code,
        "lecturerId": ObjectId(data.lecturerId) if data.lecturerId else None,
        "capacity": data.capacity,
        "minToOpen": data.minToOpen,
        "schedule": slots,
    }
    grew = 0  # số chỗ tăng thêm (sửa lớp) → SAU commit đôn bấy nhiêu người từ danh sách chờ (T5.05)
    # Gđ 12: lớp đang giữ chỗ cho lần phân bổ nguyện vọng → đổi LỊCH / học phần / học kỳ làm sai phép tính đã giữ chỗ
    held = await held_section_ids(db) if section_id else set[str]()

    async def tx(s: AsyncClientSession) -> str:
        nonlocal grew
        grew = 0  # callback có thể bị driver CHẠY LẠI → đặt lại giá trị của lần chạy trước
        ts = timestamp()
        if section_id:
            before = await db["classsections"].find_one(
                {"_id": target},
                {"semesterId": 1, "courseId": 1, "enrolledCount": 1, "capacity": 1, "schedule": 1, "status": 1},
                session=s,
            )
            if before is None:
                return "NOT_FOUND"
            if before.get("status") == "cancelled":  # Gđ 13: hủy chen giữa lúc kiểm và lúc ghi
                return "CANCELLED"
            moved = before["semesterId"] != doc["semesterId"] or before["courseId"] != doc["courseId"]
            if str(target) in held and (moved or _times(before.get("schedule") or []) != _times(slots)):
                return "RUN_APPLYING"
            if before["enrolledCount"] > 0 and moved:
                return "HAS_STUDENTS"
            # KHÔNG ghi enrolledCount từ form. Điều kiện sĩ số kiểm NGAY lúc ghi (nguyên tử, như luật 6)
            res = await db["classsections"].update_one(
                {"_id": target, "enrolledCount": {"$lte": data.capacity}},
                {"$set": {**doc, "updatedAt": ts}},
                session=s,
            )
            if res.matched_count == 0:
                return "CAPACITY_TOO_LOW"
            grew = max(0, data.capacity - before["capacity"])
            meta = {"code": data.code, "capacityBefore": before["capacity"], "capacityAfter": data.capacity}
            await db["auditlogs"].insert_one(audit(actor, "admin.update", "ClassSection", target, meta, ts), session=s)
        else:
            new = {**doc, "_id": target, "enrolledCount": 0, "status": "open", "createdAt": ts, "updatedAt": ts}
            await db["classsections"].insert_one(new, session=s)
            meta = {"code": data.code}
            await db["auditlogs"].insert_one(audit(actor, "admin.create", "ClassSection", target, meta, ts), session=s)
        return "OK"

    try:
        outcome = await with_transaction(tx)
    except PyMongoError as e:
        if is_duplicate_key(e):
            return err(f"Mã lớp {data.code} đã tồn tại trong học kỳ này.", "DUPLICATE")
        logger.exception("[save_class_section]")
        return err("Không lưu được lớp học phần. Vui lòng thử lại.")
    if outcome == "NOT_FOUND":
        return err(SECTION_NOT_FOUND, "NOT_FOUND")
    if outcome == "CANCELLED":
        return err("Lớp đã hủy — không sửa được.", CLASS_CANCELLED)
    if outcome == "HAS_STUDENTS":
        return err("Lớp đã có sinh viên đăng ký — không thể đổi học kỳ hoặc học phần.", "IN_USE")
    if outcome == "RUN_APPLYING":
        return err(
            "Lớp đang giữ chỗ cho lần phân bổ nguyện vọng chưa ghi xong — chưa đổi được lịch / học phần. "
            "Ghi xong (hoặc dừng) lần phân bổ trước.",
            "RUN_APPLYING",
        )
    if outcome == "CAPACITY_TOO_LOW":
        current = await db["classsections"].find_one({"_id": target}, {"enrolledCount": 1})
        count = current["enrolledCount"] if current else "?"
        return err(f"Sĩ số tối đa không được nhỏ hơn số sinh viên đã đăng ký ({count}).", "CAPACITY_TOO_LOW")
    await promote_seats(db, target, grew, now)
    return ok({"id": str(target)})


async def _lecturer_exists(db: AsyncDatabase[Doc], lecturer_id: str | None) -> bool:
    if not lecturer_id:
        return True
    return await db["lecturers"].find_one({"_id": ObjectId(lecturer_id)}, {"_id": 1}) is not None


async def delete_class_section(db: AsyncDatabase[Doc], section_id: str, actor: CurrentUser) -> Doc:
    oid = to_object_id(section_id)
    if oid is None:
        return err("Lớp học phần không tồn tại.", "NOT_FOUND")
    if await db["classsections"].find_one({"_id": oid, "status": "cancelled"}, {"_id": 1}):
        # Gđ 13 (RT5): lớp hủy là HỒ SƠ (lý do, ai hủy, nhật ký trỏ tới) — xóa sẽ mất dấu + gỡ hàng chờ im lặng
        return err("Lớp đã hủy — giữ lại làm hồ sơ, không xóa được.", CLASS_CANCELLED)
    has_enrollments, has_grades = await asyncio.gather(
        db["enrollments"].find_one({"classSectionId": oid}, {"_id": 1}),
        db["grades"].find_one({"classSectionId": oid}, {"_id": 1}),
    )
    if has_enrollments:
        return err("Không thể xóa: lớp đã có sinh viên đăng ký.", "IN_USE")
    if has_grades:
        return err("Không thể xóa: lớp đã có điểm.", "IN_USE")

    async def tx(s: AsyncClientSession) -> bool:
        # enrolledCount: 0 trong điều kiện → không xóa nếu có SV vừa giữ chỗ sau bước kiểm tra trên
        doc = await db["classsections"].find_one_and_delete(
            {"_id": oid, "enrolledCount": 0, "status": {"$ne": "cancelled"}}, session=s
        )
        if doc is None:
            return False
        # Hàng chờ của lớp đã xóa không còn ý nghĩa (bản TS để lại bản ghi mồ côi — review T6.05)
        await db["waitlistentries"].delete_many({"classSectionId": oid}, session=s)
        meta = {"code": doc["code"]}
        await db["auditlogs"].insert_one(audit(actor, "admin.delete", "ClassSection", oid, meta), session=s)
        return True

    try:
        deleted = await with_transaction(tx)
    except PyMongoError:
        logger.exception("[delete_class_section]")
        return err("Không xóa được lớp học phần. Vui lòng thử lại.")
    return ok({"id": str(oid)}) if deleted else err("Lớp không tồn tại hoặc vừa có sinh viên đăng ký.", "NOT_FOUND")


async def reconcile_seat_counts(db: AsyncDatabase[Doc], semester_id: str, actor: CurrentUser, now: datetime) -> Doc:
    """ĐỒNG BỘ SĨ SỐ (T3.07): đưa `enrolledCount` về đúng số Enrollment của từng lớp trong học kỳ.

    Cần vì "giữ chỗ trước, transaction sau": tiến trình chết giữa lúc giữ và trả chỗ → lớp THỪA 1 chỗ (không bao
    giờ vượt sĩ số). An toàn khi đang có người đăng ký:
    - THỪA có thể là chỗ ĐANG được giữ hợp lệ → chỉ hạ khi lớp đã yên ≥ RECONCILE_QUIET, và cập nhật có điều kiện
      đúng giá trị vừa đọc (compare-and-set) → có ai vừa giữ/trả chỗ thì lệnh không khớp, bỏ qua (`skippedBusy`).
    - THIẾU (không xảy ra theo thiết kế) → nâng ngay (chiều an toàn).
    Chỗ rò vừa thu hồi → ưu tiên người trong danh sách chờ (T5.05).

    Review T6.05: compare-and-set so CẢ `enrolledCount` lẫn `updatedAt` vừa đọc — hủy đăng ký "đánh dấu bận"
    lớp (chạm `updatedAt`) TRƯỚC transaction → đồng bộ chạy xen giữa lúc xóa Enrollment và lúc trả chỗ không khớp.
    Đọc lớp TRƯỚC rồi mới đếm Enrollment (tuần tự).
    """
    sid = to_object_id(semester_id)
    if sid is None:
        return err("Học kỳ không tồn tại.", "NOT_FOUND")
    # Gđ 12: lớp đang GIỮ chỗ cho phân bổ nguyện vọng (mục ghi chưa có kết quả) → enrolledCount > số Enrollment là ĐÚNG
    # thiết kế. Đọc TRƯỚC lớp + đếm (review 25/11): đọc sau thì lô ghi cuối có thể chen giữa → số đếm cũ + "hết giữ" →
    # trừ sai.
    held = await held_section_ids(db)
    sections = (
        await db["classsections"].find({"semesterId": sid}, {"code": 1, "enrolledCount": 1, "updatedAt": 1}).to_list()
    )
    counts = await _aggregate(
        db, [{"$match": {"semesterId": sid}}, {"$group": {"_id": "$classSectionId", "n": {"$sum": 1}}}]
    )
    actual = {str(c["_id"]): c["n"] for c in counts}
    fixed: list[Doc] = []
    skipped_busy = 0
    for s in sections:
        n = actual.get(str(s["_id"]), 0)
        if s["enrolledCount"] == n:
            continue
        if str(s["_id"]) in held:
            skipped_busy += 1
            continue
        updated_at = s.get("updatedAt")
        quiet = updated_at is not None and now - updated_at >= RECONCILE_QUIET
        if s["enrolledCount"] > n and not quiet:
            skipped_busy += 1
            continue
        res = await db["classsections"].update_one(
            {"_id": s["_id"], "enrolledCount": s["enrolledCount"], "updatedAt": updated_at},
            {"$set": {"enrolledCount": n, "updatedAt": timestamp()}},
        )
        if res.modified_count == 1:
            fixed.append({"code": s["code"], "before": s["enrolledCount"], "after": n})
            if n < s["enrolledCount"]:
                await promote_seats(db, s["_id"], s["enrolledCount"] - n, now)
        else:
            skipped_busy += 1
    result = {"checked": len(sections), "fixed": fixed, "skippedBusy": skipped_busy}
    if fixed:
        meta = {"fixed": fixed, "skippedBusy": skipped_busy}
        await db["auditlogs"].insert_one(audit(actor, "admin.reconcile", "Semester", sid, meta))
    return ok(result)


async def _aggregate(db: AsyncDatabase[Doc], pipeline: list[Doc]) -> list[Doc]:
    return await (await db["enrollments"].aggregate(pipeline)).to_list()
