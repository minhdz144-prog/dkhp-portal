"""HỌC KỲ (quản trị) — bản Python của `semester.service.ts`. T6.04 gói D: phần ĐỌC; T6.05 gói A: GHI."""

import asyncio
import logging
from datetime import timedelta
from typing import Any

from bson import ObjectId
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.database import AsyncDatabase
from pymongo.errors import PyMongoError

from app.core.db import Doc, with_transaction
from app.core.result import err, ok
from app.domain.datetime_vn import parse_date_vn
from app.domain.tuition import tuition_view
from app.schemas.admin import SemesterInput
from app.schemas.auth import CurrentUser
from app.schemas.common import iso_js, paginated, regex_ci, to_object_id
from app.services.admin_common import audit, is_duplicate_key, timestamp
from app.services.allocation_service import has_active_preference

logger = logging.getLogger("lo_trinh")


async def _count_by_semester(db: AsyncDatabase[Doc], collection: str, ids: list[Any]) -> dict[str, int]:
    rows = await (
        await db[collection].aggregate(
            [{"$match": {"semesterId": {"$in": ids}}}, {"$group": {"_id": "$semesterId", "n": {"$sum": 1}}}]
        )
    ).to_list()
    return {str(r["_id"]): r["n"] for r in rows}


async def list_semesters(db: AsyncDatabase[Doc], q: str, page: int, page_size: int) -> dict[str, Any]:
    flt: Doc = {"$or": [{"code": regex_ci(q)}, {"name": regex_ci(q)}]} if q else {}
    total, docs = await asyncio.gather(
        db["semesters"].count_documents(flt),
        db["semesters"].find(flt).sort("startDate", -1).skip((page - 1) * page_size).limit(page_size).to_list(),
    )
    ids = [d["_id"] for d in docs]
    class_by, period_by = await asyncio.gather(
        _count_by_semester(db, "classsections", ids), _count_by_semester(db, "registrationperiods", ids)
    )
    items = [
        {
            "id": str(d["_id"]),
            "code": d["code"],
            "name": d["name"],
            "academicYear": d["academicYear"],
            "term": d["term"],
            "startDate": iso_js(d["startDate"]),
            "endDate": iso_js(d["endDate"]),
            "minCredits": d["minCredits"],
            "maxCredits": d["maxCredits"],
            "isCurrent": bool(d.get("isCurrent")),
            "classCount": class_by.get(str(d["_id"]), 0),
            "periodCount": period_by.get(str(d["_id"]), 0),
            **tuition_view(d),
        }
        for d in docs
    ]
    return paginated(items, total, page, page_size)


async def list_semester_options(db: AsyncDatabase[Doc]) -> list[dict[str, Any]]:
    """Ô chọn học kỳ — học kỳ mới nhất trước."""
    docs = await db["semesters"].find({}, {"code": 1, "name": 1, "isCurrent": 1}).sort("startDate", -1).to_list()
    return [
        {"id": str(d["_id"]), "code": d["code"], "name": d["name"], "isCurrent": bool(d.get("isCurrent"))} for d in docs
    ]


# ---------------------------------------------------------------- T6.05 gói A: GHI


def semester_code(academic_year: str, term: int) -> str:
    return f"{academic_year}-HK{term}"


def default_semester_name(academic_year: str, term: int) -> str:
    years = academic_year.replace("-", "–", 1)
    return f"Học kỳ hè năm học {years}" if term == 3 else f"Học kỳ {term} năm học {years}"


def _semester_doc(data: SemesterInput) -> tuple[Doc, list[str]]:
    """(khóa `$set`, khóa `$unset`). Học phí: khóa vắng = không đụng (giữ giá cũ) · `null` = gỡ CẢ 2 khóa (bất biến
    "chưa công bố = không có khóa") · số = đặt; hạn nộp: vắng = giữ, "" = gỡ riêng hạn nộp."""
    doc: Doc = {
        "code": semester_code(data.academicYear, data.term),
        "name": data.name or default_semester_name(data.academicYear, data.term),
        "academicYear": data.academicYear,
        "term": data.term,
        "startDate": parse_date_vn(data.startDate),
        "endDate": parse_date_vn(data.endDate, end_of_day=True),
        "minCredits": data.minCredits,
        "maxCredits": data.maxCredits,
        "isCurrent": data.isCurrent,
    }
    unset: list[str] = []
    if "tuitionPerCredit" in data.model_fields_set:
        if data.tuitionPerCredit is None:
            unset = ["tuitionPerCredit", "tuitionDueAt"]
        else:
            doc["tuitionPerCredit"] = data.tuitionPerCredit
            if "tuitionDueDate" not in data.model_fields_set:
                pass  # vắng khóa hạn nộp = giữ hạn cũ (review L2)
            elif data.tuitionDueDate:
                doc["tuitionDueAt"] = parse_date_vn(data.tuitionDueDate, end_of_day=True)
            else:
                unset = ["tuitionDueAt"]
    return doc, unset


async def save_semester(
    db: AsyncDatabase[Doc], semester_id: str | None, data: SemesterInput, actor: CurrentUser
) -> Doc:
    """Lưu học kỳ. "Học kỳ hiện tại": GỠ cờ học kỳ cũ rồi mới BẬT cho học kỳ này, trong CÙNG transaction
    (partial unique index ở DB bảo đảm tối đa 1 học kỳ hiện tại — thứ tự gỡ trước, bật sau là bắt buộc)."""
    target = ObjectId() if semester_id is None else to_object_id(semester_id)
    if target is None:
        return err("Học kỳ không tồn tại.", "NOT_FOUND")
    doc, unset = _semester_doc(data)
    # Gđ 12 (RT15): đợt nguyện vọng, bảng nhu cầu, phân bổ đều theo học kỳ HIỆN TẠI của đợt → đổi giữa chừng làm lệch
    current = await db["semesters"].find_one({"isCurrent": True}, {"_id": 1})
    switching = current is not None and (
        (doc["isCurrent"] and current["_id"] != target) or (not doc["isCurrent"] and current["_id"] == target)
    )
    if switching and current is not None and await has_active_preference(db, current["_id"]):
        return err(
            "Học kỳ hiện tại còn đợt nguyện vọng chưa xong — ghi xong / dừng lần phân bổ (hoặc xóa đợt) trước khi đổi "
            "học kỳ hiện tại.",
            "PREFERENCE_ACTIVE",
        )

    async def tx(s: AsyncClientSession) -> str:
        before = await db["semesters"].find_one({"_id": target}, session=s) if semester_id else None
        if semester_id and before is None:
            return "missing"
        ts = timestamp()
        # Gđ 14 (P3): đổi đơn giá (kể cả bỏ trống) làm phải thu đổi HỒI TỐ → khóa khi đã có giao dịch còn hiệu lực
        if before is not None and "tuitionPerCredit" in data.model_fields_set:
            if data.tuitionPerCredit != before.get("tuitionPerCredit") and await _has_live_payment(db, target, ts, s):
                return "locked"
        if doc["isCurrent"]:
            await db["semesters"].update_many(
                {"isCurrent": True, "_id": {"$ne": target}}, {"$set": {"isCurrent": False, "updatedAt": ts}}, session=s
            )
        if semester_id:
            update: Doc = {"$set": {**doc, "updatedAt": ts}}
            if unset:
                update["$unset"] = dict.fromkeys(unset, "")
            await db["semesters"].update_one({"_id": target}, update, session=s)
        else:
            await db["semesters"].insert_one({"_id": target, **doc, "createdAt": ts, "updatedAt": ts}, session=s)
        prev: Doc | None = (
            {"minCredits": before["minCredits"], "maxCredits": before["maxCredits"], "isCurrent": before["isCurrent"]}
            if before
            else None
        )
        if prev is not None and before is not None and before.get("tuitionPerCredit") is not None:
            prev["tuitionPerCredit"] = before["tuitionPerCredit"]  # chỉ khi học kỳ cũ có — nhật ký cũ giữ nguyên dạng
        action = "admin.update" if semester_id else "admin.create"
        meta = {"code": doc["code"], "before": prev}
        await db["auditlogs"].insert_one(audit(actor, action, "Semester", target, meta, ts), session=s)
        return "ok"

    try:
        saved = await with_transaction(tx)
    except PyMongoError as e:
        if is_duplicate_key(e):
            return err(f"Học kỳ {doc['code']} đã tồn tại.", "DUPLICATE")
        logger.exception("[save_semester]")
        return err("Không lưu được học kỳ. Vui lòng thử lại.")
    if saved == "locked":
        return err("Học kỳ đã có giao dịch học phí — không đổi được đơn giá (hạn nộp vẫn sửa được).", "TUITION_LOCKED")
    return ok({"id": str(target)}) if saved == "ok" else err("Học kỳ không tồn tại hoặc đã bị xóa.", "NOT_FOUND")


async def _has_live_payment(db: AsyncDatabase[Doc], semester_id: Any, now: Any, s: AsyncClientSession) -> bool:
    """Có lệnh `paid` · `review` · `pending` CÒN HẠN (`expiresAt + 5′ > now`)? `expired`/`failed` không khóa."""
    live = {
        "semesterId": semester_id,
        "$or": [
            {"status": {"$in": ["paid", "review"]}},
            {"status": "pending", "expiresAt": {"$gt": now - timedelta(minutes=5)}},
        ],
    }
    return await db["tuitionpayments"].find_one(live, {"_id": 1}, session=s) is not None


async def delete_semester(db: AsyncDatabase[Doc], semester_id: str, actor: CurrentUser) -> Doc:
    oid = to_object_id(semester_id)
    if oid is None:
        return err("Học kỳ không tồn tại.", "NOT_FOUND")
    refs = (
        "classsections", "registrationperiods", "grades", "enrollments", "preferenceperiods", "tuitionpayments",
        "tuitionrefunds",
    )  # fmt: skip
    (
        has_classes,
        has_periods,
        has_grades,
        has_enrollments,
        has_preferences,
        has_payments,
        has_refunds,
    ) = await asyncio.gather(*(db[c].find_one({"semesterId": oid}, {"_id": 1}) for c in refs))
    if has_classes:
        return err("Không thể xóa: học kỳ đã có lớp học phần.", "IN_USE")
    if has_periods:
        return err("Không thể xóa: học kỳ đã có đợt đăng ký.", "IN_USE")
    if has_preferences:
        return err("Không thể xóa: học kỳ đã có đợt nguyện vọng.", "IN_USE")
    if has_payments or has_refunds:
        return err("Không thể xóa: học kỳ đã có giao dịch học phí.", "IN_USE")
    if has_grades or has_enrollments:
        return err("Không thể xóa: học kỳ đã có dữ liệu học tập (điểm/đăng ký).", "IN_USE")

    async def tx(s: AsyncClientSession) -> bool:
        doc = await db["semesters"].find_one_and_delete({"_id": oid}, session=s)
        if doc is None:
            return False
        meta = {"code": doc["code"]}
        await db["auditlogs"].insert_one(audit(actor, "admin.delete", "Semester", oid, meta), session=s)
        return True

    try:
        deleted = await with_transaction(tx)
    except PyMongoError:
        logger.exception("[delete_semester]")
        return err("Không xóa được học kỳ. Vui lòng thử lại.")
    return ok({"id": str(oid)}) if deleted else err("Học kỳ không tồn tại hoặc đã bị xóa.", "NOT_FOUND")
