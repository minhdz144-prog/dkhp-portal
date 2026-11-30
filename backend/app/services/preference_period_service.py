"""ĐỢT NGUYỆN VỌNG — quản trị (Gđ 12). Collection RIÊNG `preferenceperiods`: không nơi nào của đăng ký trực tiếp đọc nó
(scout: ≥ 6 nơi coi mọi đợt theo thời gian là đợt trực tiếp đang mở).

Quy tắc (claude-02 mục 2):
- Chỉ tạo cho học kỳ HIỆN TẠI; cần `LOTTERY_KEY`. Mã cam kết = H(bí mật), bí mật = HMAC(khóa, mã đợt) → tính lúc
  TẠO, công bố ngay, KHÔNG đổi; bí mật KHÔNG lưu ở đâu (người chỉ đọc được DB không biết).
- "Thế giới đóng" (red team RT3): trùng đối tượng với ĐỢT TRỰC TIẾP cùng học kỳ có cửa sổ giao nhau → `FCFS_OVERLAP`
  (SV giành chỗ thẳng rồi mới nộp phần còn lại → "khai thật là tối ưu" sai). Lúc chốt/tính kiểm lại: đợt trực tiếp
  trùng đối tượng từng MỞ trong [mở, bây giờ] → chặn. Trùng đối tượng = (khóa: 1 bên rỗng hoặc giao khác rỗng) VÀ
  (ngành: như vậy).
- Sửa: chỉ khi CHƯA đóng. Xóa: đang mở → `IN_USE`; đã đóng mà có nguyện vọng → `HAS_WISHES`.
"""

import asyncio
import logging
from datetime import datetime
from typing import Any

from bson import ObjectId
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.database import AsyncDatabase
from pymongo.errors import PyMongoError

from app.allocation.lottery import commitment, derive_secret
from app.core.config import settings
from app.core.db import Doc, with_transaction
from app.core.result import err, ok
from app.domain.datetime_vn import format_datetime_vn, parse_datetime_vn
from app.schemas.auth import CurrentUser
from app.schemas.common import iso_js, to_object_id
from app.schemas.preference import PreferencePeriodInput
from app.services.admin_common import audit, timestamp
from app.services.registration_period_service import period_status

logger = logging.getLogger("lo_trinh")

PERIOD_NOT_FOUND = "Đợt nguyện vọng không tồn tại hoặc đã bị xóa."
KEY_MISSING = "Chưa cấu hình khóa bốc thăm (LOTTERY_KEY) — chưa tạo được đợt nguyện vọng."
TERMINAL = ("applied", "stopped", "undone")


def lottery_key() -> str:
    return settings.lottery_key.get_secret_value()


def audiences_overlap(c1: list[int], m1: list[Any], c2: list[int], m2: list[Any]) -> bool:
    """Đối tượng giao nhau: mỗi chiều (khóa, ngành) — 1 bên rỗng ("mọi") hoặc có phần tử chung."""
    cohorts = not c1 or not c2 or bool(set(c1) & set(c2))
    majors = not m1 or not m2 or bool({str(x) for x in m1} & {str(x) for x in m2})
    return cohorts and majors


async def overlapping_fcfs(db: AsyncDatabase[Doc], period: Doc, start: datetime, end: datetime) -> Doc | None:
    """Đợt TRỰC TIẾP cùng học kỳ, trùng đối tượng, có cửa sổ [mở, đóng) giao [start, end) — None = thế giới đóng."""
    docs = (
        await db["registrationperiods"]
        .find({"semesterId": period["semesterId"], "openAt": {"$lt": end}, "closeAt": {"$gt": start}})
        .sort("openAt", 1)
        .to_list()
    )
    for d in docs:
        if audiences_overlap(
            list(period.get("targetCohorts") or []),
            list(period.get("targetMajorIds") or []),
            list(d.get("targetCohorts") or []),
            list(d.get("targetMajorIds") or []),
        ):
            return d
    return None


def overlap_message(d: Doc) -> str:
    return (
        f"Trùng thời gian với đợt đăng ký trực tiếp «{d['name']}» ({format_datetime_vn(d['openAt'])} – "
        f"{format_datetime_vn(d['closeAt'])}) cho cùng đối tượng. Dời đợt trực tiếp hoặc đổi thời gian/đối tượng."
    )


def _period_view(d: Doc, now: datetime) -> dict[str, Any]:
    return {
        "id": str(d["_id"]),
        "semesterId": str(d["semesterId"]),
        "name": d["name"],
        "openAt": iso_js(d["openAt"]),
        "closeAt": iso_js(d["closeAt"]),
        "targetCohorts": list(d.get("targetCohorts") or []),
        "targetMajorIds": [str(m) for m in d.get("targetMajorIds") or []],
        "priority": d.get("priority", "cohort"),
        "maxCourses": d.get("maxCourses", 10),
        "commitment": d["lotteryCommitment"],
        "status": period_status(d["openAt"], d["closeAt"], now),
        "runId": str(d["runId"]) if d.get("runId") else None,
    }


def run_summary(run: Doc | None, applied: int = 0) -> dict[str, Any] | None:
    """Tóm tắt lần chạy — CHỈ số tổng hợp (không dữ liệu từng SV); bí mật + khóa chỉ công bố khi đã xong."""
    if run is None:
        return None
    rnd = run.get("randomness") or {}
    done = run["status"] == "applied"
    return {
        "id": str(run["_id"]),
        "status": run["status"],
        "frozenAt": iso_js(run["frozenAt"]),
        "participants": len(run.get("receipts") or []),
        "tierCounts": run.get("tierCounts") or {},
        "beacon": run.get("beacon"),
        "randomness": {
            "mode": rnd.get("mode"),
            "round": rnd.get("round"),
            "roundTime": iso_js(rnd["roundTime"]) if rnd.get("roundTime") else None,
            "value": rnd.get("value") if run["status"] not in ("frozen", "computing") else None,
        },
        "stats": run.get("stats"),
        "resultDigest": run.get("resultDigest") if done else None,
        "heldSeats": sum((run.get("held") or {}).values()),
        "progress": {"applied": applied, "total": len(run.get("receipts") or [])},
        "computedAt": iso_js(run["computedAt"]) if run.get("computedAt") else None,
        "appliedAt": iso_js(run["appliedAt"]) if run.get("appliedAt") else None,
        "note": run.get("note"),
    }


async def _semester_codes(db: AsyncDatabase[Doc], ids: list[ObjectId]) -> dict[str, str]:
    docs = await db["semesters"].find({"_id": {"$in": ids}}, {"code": 1}).to_list()
    return {str(s["_id"]): s["code"] for s in docs}


async def _wish_counts(db: AsyncDatabase[Doc], period_ids: list[ObjectId]) -> dict[str, int]:
    rows = await (
        await db["coursepreferences"].aggregate(
            [{"$match": {"periodId": {"$in": period_ids}}}, {"$group": {"_id": "$periodId", "n": {"$sum": 1}}}]
        )
    ).to_list()
    return {str(r["_id"]): r["n"] for r in rows}


async def applied_count(db: AsyncDatabase[Doc], run_id: ObjectId) -> int:
    return await db["allocationresults"].count_documents({"runId": run_id, "apply.status": "applied"})


async def list_periods(db: AsyncDatabase[Doc], now: datetime) -> list[dict[str, Any]]:
    docs = await db["preferenceperiods"].find({}).sort("openAt", -1).limit(100).to_list()
    ids = [d["_id"] for d in docs]
    codes, counts, runs = await asyncio.gather(
        _semester_codes(db, list({d["semesterId"] for d in docs})),
        _wish_counts(db, ids),
        db["allocationruns"].find({"periodId": {"$in": ids}}).to_list(),
    )
    run_by = {str(r["periodId"]): r for r in runs}
    out: list[dict[str, Any]] = []
    for d in docs:
        run = run_by.get(str(d["_id"]))
        applied = (
            await applied_count(db, run["_id"]) if run and run["status"] in ("applying", "applied", "stopped") else 0
        )
        out.append(
            _period_view(d, now)
            | {
                "semesterCode": codes.get(str(d["semesterId"]), "?"),
                "wishCount": counts.get(str(d["_id"]), 0),
                "run": run_summary(run, applied),
            }
        )
    return out


async def demand(db: AsyncDatabase[Doc], period: Doc) -> list[dict[str, Any]]:
    """Nhu cầu: mỗi học phần có trong nguyện vọng — số SV muốn, chỗ còn của các lớp đang mở, chênh (KHÔNG phân bổ)."""
    rows = await (
        await db["coursepreferences"].aggregate(
            [
                {"$match": {"periodId": period["_id"]}},
                {"$unwind": "$courses"},
                {"$group": {"_id": "$courses.courseId", "wanted": {"$sum": 1}}},
            ]
        )
    ).to_list()
    course_ids = [r["_id"] for r in rows]
    courses, sections = await asyncio.gather(
        db["courses"].find({"_id": {"$in": course_ids}}, {"code": 1, "name": 1, "credits": 1}).to_list(),
        db["classsections"]
        .find(
            {"semesterId": period["semesterId"], "courseId": {"$in": course_ids}, "status": "open"},
            {"courseId": 1, "capacity": 1, "enrolledCount": 1},
        )
        .to_list(),
    )
    seats: dict[str, int] = {}
    count: dict[str, int] = {}
    for s in sections:
        k = str(s["courseId"])
        seats[k] = seats.get(k, 0) + max(0, s["capacity"] - s["enrolledCount"])
        count[k] = count.get(k, 0) + 1
    by = {str(c["_id"]): c for c in courses}
    out = [
        {
            "courseId": str(r["_id"]),
            "code": by.get(str(r["_id"]), {}).get("code", "?"),
            "name": by.get(str(r["_id"]), {}).get("name", ""),
            "credits": by.get(str(r["_id"]), {}).get("credits", 0),
            "wanted": r["wanted"],
            "sections": count.get(str(r["_id"]), 0),
            "seats": seats.get(str(r["_id"]), 0),
            "gap": r["wanted"] - seats.get(str(r["_id"]), 0),
        }
        for r in rows
    ]
    return sorted(out, key=lambda x: (-x["gap"], x["code"]))


async def get_period_detail(db: AsyncDatabase[Doc], period_id: str, now: datetime) -> Doc:
    oid = to_object_id(period_id)
    period = await db["preferenceperiods"].find_one({"_id": oid}) if oid else None
    if period is None:
        return err(PERIOD_NOT_FOUND, "NOT_FOUND")
    wish_count, run, overlap, semester = await asyncio.gather(
        db["coursepreferences"].count_documents({"periodId": period["_id"]}),
        db["allocationruns"].find_one({"periodId": period["_id"]}),
        overlapping_fcfs(db, period, period["openAt"], max(now, period["closeAt"])),
        db["semesters"].find_one({"_id": period["semesterId"]}, {"code": 1, "name": 1, "maxCredits": 1}),
    )
    applied = await applied_count(db, run["_id"]) if run else 0
    return ok(
        _period_view(period, now)
        | {
            "semester": {"code": semester["code"], "name": semester["name"]} if semester else None,
            "wishCount": wish_count,
            "demand": await demand(db, period),
            "overlap": {"id": str(overlap["_id"]), "name": overlap["name"], "message": overlap_message(overlap)}
            if overlap
            else None,
            "run": run_summary(run, applied),
        }
    )


async def save_period(
    db: AsyncDatabase[Doc],
    period_id: str | None,
    data: PreferencePeriodInput,
    actor: CurrentUser,
    now: datetime,
    *,
    created_by: str = "admin",
    tag: str | None = None,
) -> Doc:
    key = lottery_key()
    if not key:
        return err(KEY_MISSING, "LOTTERY_KEY_MISSING")
    target = ObjectId() if period_id is None else to_object_id(period_id)
    if target is None:
        return err(PERIOD_NOT_FOUND, "NOT_FOUND")
    semester = await db["semesters"].find_one({"_id": ObjectId(data.semesterId)}, {"isCurrent": 1})
    if semester is None:
        return err("Học kỳ không tồn tại.", "INVALID_REFERENCE")
    if not semester.get("isCurrent"):
        return err("Chỉ tạo đợt nguyện vọng cho học kỳ hiện tại.", "NOT_CURRENT_SEMESTER")
    majors = [ObjectId(i) for i in dict.fromkeys(data.targetMajorIds)]
    if majors and await db["majors"].count_documents({"_id": {"$in": majors}}) != len(majors):
        return err("Có ngành không tồn tại. Vui lòng tải lại trang.", "INVALID_REFERENCE")
    doc: Doc = {
        "semesterId": semester["_id"],
        "name": data.name,
        "openAt": parse_datetime_vn(data.openAt),
        "closeAt": parse_datetime_vn(data.closeAt),
        "targetCohorts": sorted(dict.fromkeys(data.targetCohorts)),
        "targetMajorIds": majors,
        "priority": data.priority,
        "maxCourses": data.maxCourses,
    }
    overlap = await overlapping_fcfs(db, doc, doc["openAt"], doc["closeAt"])
    if overlap is not None:
        return err(overlap_message(overlap), "FCFS_OVERLAP")

    async def tx(s: AsyncClientSession) -> str:
        ts = timestamp()
        if period_id:
            before = await db["preferenceperiods"].find_one({"_id": target}, session=s)
            if before is None:
                return "NOT_FOUND"
            if now >= before["closeAt"] or before.get("runId"):
                return "CLOSED"
            if before["semesterId"] != doc["semesterId"]:
                return "SEMESTER"
            await db["preferenceperiods"].update_one({"_id": target}, {"$set": {**doc, "updatedAt": ts}}, session=s)
            meta = {"name": doc["name"], "before": {"openAt": before["openAt"], "closeAt": before["closeAt"]}}
            action = "admin.update"
        else:
            await db["preferenceperiods"].insert_one(
                {
                    "_id": target,
                    **doc,
                    # công bố NGAY lúc tạo, không bao giờ đổi; bí mật suy ra từ khóa máy chủ, KHÔNG lưu
                    "lotteryCommitment": commitment(derive_secret(key, str(target))),
                    "runId": None,
                    "dryRunUntil": None,
                    "createdBy": created_by,
                    "tag": tag,
                    "restore": [],
                    "createdAt": ts,
                    "updatedAt": ts,
                },
                session=s,
            )
            meta = {"name": doc["name"]}
            action = "admin.create"
        await db["auditlogs"].insert_one(audit(actor, action, "PreferencePeriod", target, meta, ts), session=s)
        return "OK"

    try:
        outcome = await with_transaction(tx)
    except PyMongoError:
        logger.exception("[save_preference_period]")
        return err("Không lưu được đợt nguyện vọng. Vui lòng thử lại.")
    if outcome == "NOT_FOUND":
        return err(PERIOD_NOT_FOUND, "NOT_FOUND")
    if outcome == "CLOSED":
        return err(
            "Đợt đã đóng — không sửa được (nguyện vọng đã nộp phải giữ nguyên để chốt danh sách).", "PERIOD_CLOSED"
        )
    if outcome == "SEMESTER":
        return err("Không đổi được học kỳ của đợt nguyện vọng.", "IN_USE")
    return ok({"id": str(target)})


async def delete_period(db: AsyncDatabase[Doc], period_id: str, actor: CurrentUser, now: datetime) -> Doc:
    oid = to_object_id(period_id)
    if oid is None:
        return err(PERIOD_NOT_FOUND, "NOT_FOUND")

    async def tx(s: AsyncClientSession) -> str:
        doc = await db["preferenceperiods"].find_one({"_id": oid}, session=s)
        if doc is None:
            return "NOT_FOUND"
        status = period_status(doc["openAt"], doc["closeAt"], now)
        if status == "open":
            return "OPEN"
        if doc.get("runId") or (
            status == "closed" and await db["coursepreferences"].find_one({"periodId": oid}, {"_id": 1}, session=s)
        ):
            return "HAS_WISHES"
        await db["coursepreferences"].delete_many({"periodId": oid}, session=s)
        await db["preferenceperiods"].delete_one({"_id": oid}, session=s)
        meta = {"name": doc["name"]}
        await db["auditlogs"].insert_one(audit(actor, "admin.delete", "PreferencePeriod", oid, meta), session=s)
        return "OK"

    try:
        outcome = await with_transaction(tx)
    except PyMongoError:
        logger.exception("[delete_preference_period]")
        return err("Không xóa được đợt nguyện vọng. Vui lòng thử lại.")
    if outcome == "NOT_FOUND":
        return err(PERIOD_NOT_FOUND, "NOT_FOUND")
    if outcome == "OPEN":
        return err("Không thể xóa đợt đang mở — sinh viên đang nộp nguyện vọng.", "IN_USE")
    if outcome == "HAS_WISHES":
        return err("Đợt đã đóng và có nguyện vọng — không xóa được (giữ để chốt danh sách / kiểm toán).", "HAS_WISHES")
    return ok({"id": str(oid)})
