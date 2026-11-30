"""ĐỢT ĐĂNG KÝ (quản trị) — bản Python của `registration-period.service.ts`. T6.04 gói D: ĐỌC; T6.05: GHI."""

import asyncio
import logging
from datetime import datetime
from typing import Any, Literal

from bson import ObjectId
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.database import AsyncDatabase
from pymongo.errors import PyMongoError

from app.core.db import Doc, with_transaction
from app.core.result import err, ok
from app.domain.datetime_vn import parse_datetime_vn
from app.schemas.admin import RegistrationPeriodInput
from app.schemas.auth import CurrentUser
from app.schemas.common import iso_js, paginated, to_object_id
from app.services.admin_common import audit, timestamp
from app.services.class_cancel_common import pending_cancellations, period_open_or_soon

logger = logging.getLogger("lo_trinh")


def period_status(open_at: datetime, close_at: datetime, now: datetime) -> Literal["upcoming", "open", "closed"]:
    """Trạng thái đợt tại `now` — nửa mở [openAt, closeAt), khớp luật 1 (`periodStatus` của TS)."""
    if now < open_at:
        return "upcoming"
    if now < close_at:
        return "open"
    return "closed"


async def list_registration_periods(
    db: AsyncDatabase[Doc], semester_id: ObjectId | None, page: int, page_size: int, now: datetime
) -> dict[str, Any]:
    flt: Doc = {"semesterId": semester_id} if semester_id else {}
    total, docs = await asyncio.gather(
        db["registrationperiods"].count_documents(flt),
        db["registrationperiods"].find(flt).sort("openAt", -1).skip((page - 1) * page_size).limit(page_size).to_list(),
    )
    semesters, majors = await asyncio.gather(
        db["semesters"].find({"_id": {"$in": [d["semesterId"] for d in docs]}}, {"code": 1}).to_list(),
        db["majors"]
        .find({"_id": {"$in": [m for d in docs for m in d.get("targetMajorIds") or []]}}, {"name": 1})
        .to_list(),
    )
    semester_by = {str(s["_id"]): s["code"] for s in semesters}
    major_by = {str(m["_id"]): m["name"] for m in majors}
    items = [
        {
            "id": str(d["_id"]),
            "semesterId": str(d["semesterId"]),
            "semesterCode": semester_by.get(str(d["semesterId"]), "?"),
            "name": d["name"],
            "openAt": iso_js(d["openAt"]),
            "closeAt": iso_js(d["closeAt"]),
            "cancelDeadline": iso_js(d["cancelDeadline"]) if d.get("cancelDeadline") else None,
            "targetCohorts": list(d.get("targetCohorts") or []),
            "targetMajorIds": [str(m) for m in d.get("targetMajorIds") or []],
            "targetMajorNames": [major_by.get(str(m), "?") for m in d.get("targetMajorIds") or []],
            "status": period_status(d["openAt"], d["closeAt"], now),
        }
        for d in docs
    ]
    return paginated(items, total, page, page_size)


async def list_major_options(db: AsyncDatabase[Doc]) -> list[dict[str, str]]:
    docs = await db["majors"].find({}, {"code": 1, "name": 1}).sort("name", 1).to_list()
    return [{"id": str(m["_id"]), "code": m["code"], "name": m["name"]} for m in docs]


# ---------------------------------------------------------------- T6.05 gói A: GHI

PERIOD_NOT_FOUND = "Đợt đăng ký không tồn tại hoặc đã bị xóa."


def _period_doc(data: RegistrationPeriodInput) -> Doc:
    return {
        "semesterId": ObjectId(data.semesterId),
        "name": data.name,
        "openAt": parse_datetime_vn(data.openAt),
        "closeAt": parse_datetime_vn(data.closeAt),
        "cancelDeadline": parse_datetime_vn(data.cancelDeadline) if data.cancelDeadline else None,
        # `[...new Set(x)].sort()` của JS: bỏ trùng giữ thứ tự, sắp THEO CHUỖI (năm 4 chữ số → như sắp số)
        "targetCohorts": sorted(dict.fromkeys(data.targetCohorts), key=str),
        "targetMajorIds": [ObjectId(i) for i in dict.fromkeys(data.targetMajorIds)],
    }


async def _count_majors(db: AsyncDatabase[Doc], ids: list[ObjectId]) -> int:
    return await db["majors"].count_documents({"_id": {"$in": ids}}) if ids else 0


async def save_registration_period(
    db: AsyncDatabase[Doc], period_id: str | None, data: RegistrationPeriodInput, actor: CurrentUser, now: datetime
) -> Doc:
    target = ObjectId() if period_id is None else to_object_id(period_id)
    if target is None:
        return err("Đợt đăng ký không tồn tại.", "NOT_FOUND")
    doc = _period_doc(data)
    majors: list[ObjectId] = doc["targetMajorIds"]
    semester_ok, major_count = await asyncio.gather(
        db["semesters"].find_one({"_id": doc["semesterId"]}, {"_id": 1}), _count_majors(db, majors)
    )
    if not semester_ok:
        return err("Học kỳ không tồn tại.", "INVALID_REFERENCE")
    if major_count != len(majors):
        return err("Có ngành không tồn tại. Vui lòng tải lại trang.", "INVALID_REFERENCE")
    # Gđ 13 (RT5): còn lớp ĐANG HỦY DỞ mà đợt (sau khi lưu) đang mở / mở trong 15′ → SV sẽ đăng ký được lớp thay thế
    # trong khi luật 5 còn giữ họ ở lớp đang hủy → hoàn tất hủy trước. Đóng sớm 1 đợt (giờ đóng ≤ bây giờ) vẫn lưu được.
    if period_open_or_soon(doc, now):
        pending = await pending_cancellations(db, doc["semesterId"])
        if pending:
            codes = ", ".join(p["code"] for p in pending[:5]) + ("…" if len(pending) > 5 else "")
            return err(
                f"Còn {len(pending)} lớp đang hủy dở ({codes}) — hoàn tất hủy (trang Lớp học phần, lọc «Đã hủy», "
                "«Tiếp tục hủy») trước khi mở đợt đăng ký.",
                "CANCEL_PENDING",
            )

    async def tx(s: AsyncClientSession) -> str:
        ts = timestamp()
        if period_id:
            before = await db["registrationperiods"].find_one({"_id": target}, session=s)
            if before is None:
                return "NOT_FOUND"
            was_open = period_status(before["openAt"], before["closeAt"], now) == "open"
            if was_open and before["semesterId"] != doc["semesterId"]:
                return "OPEN_LOCKED"
            await db["registrationperiods"].update_one({"_id": target}, {"$set": {**doc, "updatedAt": ts}}, session=s)
            meta = {"name": doc["name"], "before": {"openAt": before["openAt"], "closeAt": before["closeAt"]}}
            action = "admin.update"
        else:
            await db["registrationperiods"].insert_one(
                {"_id": target, **doc, "createdAt": ts, "updatedAt": ts}, session=s
            )
            meta = {"name": doc["name"]}
            action = "admin.create"
        await db["auditlogs"].insert_one(audit(actor, action, "RegistrationPeriod", target, meta, ts), session=s)
        return "OK"

    try:
        outcome = await with_transaction(tx)
    except PyMongoError:
        logger.exception("[save_registration_period]")
        return err("Không lưu được đợt đăng ký. Vui lòng thử lại.")
    if outcome == "NOT_FOUND":
        return err(PERIOD_NOT_FOUND, "NOT_FOUND")
    if outcome == "OPEN_LOCKED":
        return err("Đợt đang mở — không thể chuyển sang học kỳ khác.", "IN_USE")
    return ok({"id": str(target)})


async def delete_registration_period(db: AsyncDatabase[Doc], period_id: str, actor: CurrentUser, now: datetime) -> Doc:
    oid = to_object_id(period_id)
    if oid is None:
        return err("Đợt đăng ký không tồn tại.", "NOT_FOUND")

    async def tx(s: AsyncClientSession) -> str:
        doc = await db["registrationperiods"].find_one({"_id": oid}, session=s)
        if doc is None:
            return "NOT_FOUND"
        if period_status(doc["openAt"], doc["closeAt"], now) == "open":
            return "OPEN"
        await db["registrationperiods"].delete_one({"_id": oid}, session=s)
        meta = {"name": doc["name"]}
        await db["auditlogs"].insert_one(audit(actor, "admin.delete", "RegistrationPeriod", oid, meta), session=s)
        return "OK"

    try:
        outcome = await with_transaction(tx)
    except PyMongoError:
        logger.exception("[delete_registration_period]")
        return err("Không xóa được đợt đăng ký. Vui lòng thử lại.")
    if outcome == "NOT_FOUND":
        return err(PERIOD_NOT_FOUND, "NOT_FOUND")
    if outcome == "OPEN":
        message = "Không thể xóa đợt đang mở — sinh viên đang đăng ký. Hãy sửa thời điểm đóng để kết thúc đợt sớm."
        return err(message, "IN_USE")
    return ok({"id": str(oid)})
