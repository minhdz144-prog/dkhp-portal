"""LẦN CHẠY PHÂN BỔ NGUYỆN VỌNG (Gđ 12) — claude-02 mục 2, 3, 6, 7, 8.

    frozen ──[phân bổ]──► computing ──► computed (chỗ đã GIỮ) ──[ghi theo lô]──► applying ──► applied
    frozen / computed / applying ──[Dừng ghi và trả chỗ]──► stopped          (testkit: … ──► undoing ──► undone)

1. CHỐT (≥ 2 phút sau giờ đóng): CAS `runId` của đợt + 1 transaction tạo lần chạy (biên nhận đã sắp, dấu vân tay,
   vòng số công cộng TƯƠNG LAI) + 1 kết quả/SV với nguyện vọng chốt. Nguyện vọng lưu lúc ≥ giờ đóng → loại + ghi log.
2. PHÂN BỔ: CAS `frozen → computing` (khóa tính 5 phút, quá hạn giành lại được) → lấy số công cộng → chụp lớp/lớp cố
   định/ điểm → `allocate` (luồng riêng) → MỘT transaction: CAS `computing(token) → computed` + mọi kết quả + với
   mỗi lớp có k chỗ được chia `$inc enrolledCount +k` có điều kiện `enrolledCount + k ≤ capacity` (red team RT1: từ
   lúc này đăng ký thẳng KHÔNG chen được, PĐT không hạ sĩ số dưới số đã giữ, tắt máy không rò chỗ). 1 lớp hụt → hủy
   cả transaction → chụp lại + tính lại (cùng khóa, tối đa 3 lần).
3. GHI: 1 NGƯỜI GHI (khóa thuê 5 phút = `RECONCILE_QUIET`, gia hạn sau MỖI lớp, mất khóa → dừng ngay); con trỏ = SV lượt
   nhỏ nhất chưa xong (không bỏ qua SV kẹt); mỗi lớp ghi bằng NGUYÊN `commit_with_held_seat` như đôn hàng chờ (luật
   2–5 chạy lại trong transaction); Enrollment đã có → của lần chạy này (AuditLog `enrollment.allocate` +
   `metadata.periodId`) =
   `already`, của đăng ký thẳng = trả chỗ giữ; lỗi không rõ → kiểm Enrollment rồi mới trả / dừng lô. Hết lớp của 1 SV →
   transaction {kết quả `applied` + `notification_doc`} → đúng 1 thông báo. Hết SV → CAS `applied` + AuditLog (1 lần).
"""

import asyncio
import logging
import secrets
import time
from collections.abc import Callable
from datetime import datetime, timedelta
from typing import Any, cast

from bson import ObjectId
from pymongo import ReturnDocument, UpdateOne
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.database import AsyncDatabase
from pymongo.errors import PyMongoError

from app.allocation.lottery import (
    ALGORITHM_VERSION,
    beacon,
    commitment,
    derive_secret,
    lottery_order,
    lottery_seed,
    lottery_token,
    receipt,
    tier_of,
    wish_canonical,
)
from app.allocation.mechanism import allocate, demand_report, result_digest
from app.allocation.types import AllocationInput, OfferedCourse, OfferedSection, Participant, StudentResult
from app.core.config import settings
from app.core.db import Doc, with_transaction
from app.core.result import err, ok
from app.domain.datetime_vn import format_datetime_vn
from app.schemas.auth import CurrentUser
from app.schemas.common import iso_js, paginated, to_object_id
from app.services import public_randomness
from app.services.admin_common import audit, is_duplicate_key, timestamp
from app.services.allocation_input import load_market, load_student_context
from app.services.enrollment_service import (
    RegisterContext,
    RuleError,
    commit_with_held_seat,
    load_register_context,
    release_seat,
)
from app.services.notification_service import notification_doc
from app.services.preference_period_service import (
    KEY_MISSING,
    PERIOD_NOT_FOUND,
    lottery_key,
    overlap_message,
    overlapping_fcfs,
)
from app.services.preference_service import prefs_of, unassigned_view, wish_courses

logger = logging.getLogger("lo_trinh")

FREEZE_DELAY = timedelta(minutes=2)
LOCK_LEASE = timedelta(minutes=5)  # = RECONCILE_QUIET: transaction có thể được driver thử lại tới 120 s
CHUNK_BUDGET_S = 12.0  # < 20 s đọc / 60 s ghi của Next
DRY_RUN_BUDGET_S = 12.0
COMPUTE_RETRIES = 3
ACTIVE = ("computed", "applying")  # lần chạy đang GIỮ chỗ
RUN_NOT_FOUND = "Lần phân bổ không tồn tại."


class SeatsChanged(Exception):
    """1 lớp không còn đủ chỗ để giữ cho lần phân bổ (sĩ số đổi giữa lúc chụp và lúc ghi) → hủy cả transaction."""


class LostLock(Exception):
    """Khóa tính đã bị lệnh khác giành (quá hạn) → không ghi đè kết quả của người kia."""


def _oid(v: str | ObjectId) -> ObjectId:
    return v if isinstance(v, ObjectId) else ObjectId(v)


async def held_section_ids(db: AsyncDatabase[Doc]) -> set[str]:
    """Lớp đang có chỗ GIỮ cho phân bổ nguyện vọng = còn ≥ 1 mục ghi CHƯA có kết quả (`outcome: null`) ở BẤT KỲ lần
    chạy nào
    (đã phân bổ · đang ghi · đã dừng mà chưa trả xong · đang hoàn tác) — "Đồng bộ sĩ số" bỏ qua, sửa lịch bị chặn
    (`RUN_APPLYING`). Tính từ KẾT QUẢ chứ không từ trạng thái lần chạy (review 25/11: theo trạng thái → khe hở lúc
    dừng /
    hoàn tác / ngay lúc ghi xong → đồng bộ trừ chỗ giữ 2 lần → vượt sĩ số). Mục nào rời trạng thái "giữ" mà chưa trả
    chỗ thì
    lớp đó đã được "đánh dấu bận" trước (`_mark_busy`)."""
    rows = await (
        await db["allocationresults"].aggregate(
            [
                {"$match": {"apply.sections": {"$elemMatch": {"outcome": None}}}},
                {"$unwind": "$apply.sections"},
                {"$match": {"apply.sections.outcome": None}},
                {"$group": {"_id": "$apply.sections.sectionId"}},
            ]
        )
    ).to_list()
    return {str(r["_id"]) for r in rows}


async def has_active_preference(db: AsyncDatabase[Doc], semester_id: ObjectId, session: Any = None) -> bool:
    """Học kỳ còn đợt nguyện vọng CHƯA xong (chưa chạy, hoặc lần chạy chưa ghi xong / dừng / hoàn tác)."""
    periods = await db["preferenceperiods"].find({"semesterId": semester_id}, {"_id": 1}, session=session).to_list()
    for p in periods:
        run = await db["allocationruns"].find_one({"periodId": p["_id"]}, {"status": 1}, session=session)
        if run is None or run["status"] not in ("applied", "stopped", "undone"):
            return True
    return False


# ---------------------------------------------------------------- 1. CHỐT DANH SÁCH


async def freeze(db: AsyncDatabase[Doc], period_id: str, actor: CurrentUser, now: datetime) -> Doc:
    oid = to_object_id(period_id)
    period = await db["preferenceperiods"].find_one({"_id": oid}) if oid else None
    if period is None:
        return err(PERIOD_NOT_FOUND, "NOT_FOUND")
    if not lottery_key():
        return err(KEY_MISSING, "LOTTERY_KEY_MISSING")
    if period.get("runId"):
        return err("Đợt này đã chốt danh sách.", "ALREADY_FROZEN")
    if now < period["closeAt"] + FREEZE_DELAY:
        return err(
            f"Chỉ chốt được từ {format_datetime_vn(period['closeAt'] + FREEZE_DELAY)} (sau giờ đóng ≥ 2 phút — để mọi "
            "lệnh lưu nguyện vọng đang chạy kịp xong).",
            "TOO_EARLY",
        )
    overlap = await overlapping_fcfs(db, period, period["openAt"], now)
    if overlap is not None:
        return err(overlap_message(overlap), "FCFS_OVERLAP")
    wishes = await db["coursepreferences"].find({"periodId": period["_id"]}).to_list()
    kept = [w for w in wishes if w["updatedAt"] < period["closeAt"]]
    if len(kept) < len(wishes):
        logger.warning("[freeze] loại %d nguyện vọng lưu lúc ≥ giờ đóng (đợt %s)", len(wishes) - len(kept), oid)
    students = {
        str(s["_id"]): s
        for s in await db["students"]
        .find({"_id": {"$in": [w["studentId"] for w in kept]}}, {"studentCode": 1, "cohort": 1, "userId": 1})
        .to_list()
    }
    kept = [w for w in kept if str(w["studentId"]) in students]
    if not kept:
        return err("Chưa có nguyện vọng hợp lệ nào để chốt.", "NO_WISHES")
    priority = period.get("priority", "cohort")
    run_id = ObjectId()
    ts = timestamp()
    receipts = sorted(w["receipt"] for w in kept)
    tier_counts: dict[str, int] = {}
    rows: list[Doc] = []
    for w in kept:
        s = students[str(w["studentId"])]
        tier = tier_of(s["cohort"], priority)
        tier_counts[str(tier)] = tier_counts.get(str(tier), 0) + 1
        rows.append(
            {
                "runId": run_id,
                "periodId": period["_id"],
                "studentId": s["_id"],
                "userId": s["userId"],
                "studentCode": s["studentCode"],
                "cohort": s["cohort"],
                "tier": tier,
                "input": {
                    "courses": wish_courses(w),
                    "prefs": prefs_of(w),
                    "nonce": w["nonce"],
                    "receipt": w["receipt"],
                    "commitmentSeen": w["commitmentSeen"],
                },
                "createdAt": ts,
            }
        )
    rnd = public_randomness.plan_round(settings.public_randomness, now)
    run: Doc = {
        "_id": run_id,
        "periodId": period["_id"],
        "semesterId": period["semesterId"],
        "status": "frozen",
        "frozenAt": now,
        "frozenBy": to_object_id(actor["id"]),
        "commitment": period["lotteryCommitment"],
        "priority": priority,
        "receipts": receipts,
        "tierCounts": dict(sorted(tier_counts.items())),
        "beacon": beacon(receipts),
        "randomness": {"mode": rnd["mode"], "round": rnd["round"], "roundTime": rnd["roundTime"]},
        "algorithmVersion": ALGORITHM_VERSION,
        "computeLock": None,
        "lock": None,
        "batches": [],
        "dropped": len(wishes) - len(kept),
        "createdAt": ts,
    }

    async def tx(s: AsyncClientSession) -> bool:
        res = await db["preferenceperiods"].update_one(
            {"_id": period["_id"], "runId": None}, {"$set": {"runId": run_id, "updatedAt": ts}}, session=s
        )
        if res.modified_count == 0:
            return False  # lệnh chốt khác vừa thắng
        await db["allocationruns"].insert_one(run, session=s)
        await db["allocationresults"].insert_many(rows, session=s)
        meta = {"name": period["name"], "participants": len(rows), "dropped": run["dropped"], "beacon": run["beacon"]}
        await db["auditlogs"].insert_one(
            audit(actor, "admin.allocation_freeze", "AllocationRun", run_id, meta, ts), session=s
        )
        return True

    try:
        done = await with_transaction(tx)
    except PyMongoError as e:
        if is_duplicate_key(e):
            return err("Đợt này đã chốt danh sách.", "ALREADY_FROZEN")
        logger.exception("[freeze]")
        return err("Không chốt được danh sách. Vui lòng thử lại.")
    if not done:
        return err("Đợt này đã chốt danh sách.", "ALREADY_FROZEN")
    return ok(
        {
            "runId": str(run_id),
            "participants": len(rows),
            "dropped": run["dropped"],
            "beacon": run["beacon"],
            "randomness": {"mode": rnd["mode"], "round": rnd["round"], "roundTime": iso_js(rnd["roundTime"])},
        }
    )


# ---------------------------------------------------------------- 2. PHÂN BỔ (tính + GIỮ CHỖ)


def build_participants(results: list[Doc], fixed: dict[str, Any], scores: dict[str, Any]) -> list[Participant]:
    return [
        {
            "studentId": str(r["studentId"]),
            "cohort": r["cohort"],
            "receipt": r["input"]["receipt"],
            "courses": r["input"]["courses"],
            "prefs": r["input"]["prefs"],
            "fixed": fixed.get(str(r["studentId"]), []),
            "scores": scores.get(str(r["studentId"]), {}),
        }
        for r in results
    ]


async def compute(
    db: AsyncDatabase[Doc], run_id: str, actor: CurrentUser, now: datetime, *, transport: Any = None
) -> Doc:
    oid = to_object_id(run_id)
    run = await db["allocationruns"].find_one({"_id": oid}) if oid else None
    if run is None:
        return err(RUN_NOT_FOUND, "NOT_FOUND")
    if run["status"] == "computing" and (run.get("computeLock") or {}).get("at", now) > now - LOCK_LEASE:
        return err("Đang phân bổ ở nơi khác — đợi vài giây rồi tải lại trang.", "BUSY")
    if run["status"] not in ("frozen", "computing"):
        return err("Lần chạy này đã phân bổ rồi.", "ALREADY_COMPUTED")
    rnd = run["randomness"]
    planned: public_randomness.Beacon = {"mode": rnd["mode"], "round": rnd["round"], "roundTime": rnd["roundTime"]}
    if not public_randomness.is_ready(planned, now):
        return err(
            f"Chưa đến vòng số ngẫu nhiên công cộng (drand vòng {rnd['round']} ≈ "
            f"{format_datetime_vn(rnd['roundTime'])}).",
            "TOO_EARLY",
        )
    period = await db["preferenceperiods"].find_one({"_id": run["periodId"]})
    if period is None:
        return err(PERIOD_NOT_FOUND, "NOT_FOUND")
    overlap = await overlapping_fcfs(db, period, period["openAt"], now)
    if overlap is not None:
        return err(overlap_message(overlap), "FCFS_OVERLAP")
    key = lottery_key()
    if not key:
        return err(KEY_MISSING, "LOTTERY_KEY_MISSING")
    secret = derive_secret(key, str(run["periodId"]))
    if commitment(secret) != run["commitment"]:
        return err(
            "Khóa bốc thăm (LOTTERY_KEY) đã đổi sau khi tạo đợt — mã cam kết không khớp, không phân bổ.", "KEY_MISMATCH"
        )
    try:
        value = await public_randomness.fetch(planned, transport=transport)
    except public_randomness.RandomnessUnavailable:
        logger.exception("[compute] drand")
        return err(
            "Không lấy được số ngẫu nhiên công cộng (drand) — kiểm tra mạng rồi thử lại.", "RANDOMNESS_UNAVAILABLE"
        )

    token = secrets.token_hex(16)
    claimed = await db["allocationruns"].find_one_and_update(
        {
            "_id": run["_id"],
            "$or": [{"status": "frozen"}, {"status": "computing", "computeLock.at": {"$lt": now - LOCK_LEASE}}],
        },
        {"$set": {"status": "computing", "computeLock": {"token": token, "at": now}}},
        return_document=ReturnDocument.AFTER,
    )
    if claimed is None:
        return err("Đang phân bổ ở nơi khác — đợi vài giây rồi tải lại trang.", "BUSY")
    seed = lottery_seed(secret, run["beacon"], value)
    results = await db["allocationresults"].find({"runId": run["_id"]}).to_list()
    student_ids = [r["studentId"] for r in results]
    for attempt in range(COMPUTE_RETRIES):
        market = await load_market(db, run["semesterId"])
        fixed, scores = await load_student_context(db, run["semesterId"], student_ids, market["courses"])
        inp: AllocationInput = {
            "seed": seed,
            "priority": run.get("priority", "cohort"),
            "maxCredits": market["maxCredits"],
            "courses": market["courses"],
            "sections": market["sections"],
            "remaining": market["remaining"],
            "participants": build_participants(results, fixed, scores),
        }
        out = await asyncio.to_thread(allocate, inp)
        held: dict[str, int] = {}
        for r in out["results"]:
            for pk in r["picks"]:
                held[pk["sectionId"]] = held.get(pk["sectionId"], 0) + 1
        by_student = {r["studentId"]: r for r in out["results"]}

        async def write(
            s: AsyncClientSession,
            out: Any = out,
            held: dict[str, int] = held,
            market: Any = market,
            inp: Any = inp,
            by_student: dict[str, StudentResult] = by_student,
        ) -> None:
            await _commit_compute(
                db, s, run, token, secret, seed, value, out, held, market, inp, by_student, results, actor, now
            )

        try:
            await with_transaction(write)
        except SeatsChanged:
            logger.warning("[compute] sĩ số đổi giữa lúc chụp và lúc giữ chỗ — tính lại (lần %d)", attempt + 1)
            continue
        except LostLock:
            return err("Lệnh phân bổ khác đã tiếp quản (khóa quá hạn) — tải lại trang.", "BUSY")
        except PyMongoError:
            logger.exception("[compute]")
            await _release_compute_lock(db, run["_id"], token)
            return err("Không ghi được kết quả phân bổ. Vui lòng thử lại.")
        return ok({"stats": out["stats"], "resultDigest": out["digest"], "heldSeats": sum(held.values())})
    await _release_compute_lock(db, run["_id"], token)
    return err(
        "Sĩ số đang thay đổi liên tục (có người đăng ký/hủy trực tiếp) — tạm dừng đợt đăng ký trực tiếp rồi thử lại.",
        "SEATS_CHANGING",
    )


async def _release_compute_lock(db: AsyncDatabase[Doc], run_id: ObjectId, token: str) -> None:
    await db["allocationruns"].update_one(
        {"_id": run_id, "status": "computing", "computeLock.token": token},
        {"$set": {"status": "frozen", "computeLock": None}},
    )


async def _commit_compute(
    db: AsyncDatabase[Doc],
    s: AsyncClientSession,
    run: Doc,
    token: str,
    secret: str,
    seed: str,
    value: str,
    out: Any,
    held: dict[str, int],
    market: Any,
    inp: AllocationInput,
    by_student: dict[str, StudentResult],
    results: list[Doc],
    actor: CurrentUser,
    now: datetime,
) -> None:
    """TRANSACTION của bước 2 — chỉ thao tác DB trong session (driver có thể chạy lại)."""
    ts = timestamp()
    res = await db["allocationruns"].update_one(
        {"_id": run["_id"], "status": "computing", "computeLock.token": token},
        {
            "$set": {
                "status": "computed",
                "computeLock": None,
                "secret": secret,  # công bố khi đã ghi xong (SV kiểm H(bí mật) = mã cam kết trong TỆP biên nhận)
                "seed": seed,
                "randomness.value": value,
                "stats": out["stats"],
                "resultDigest": out["digest"],
                "maxCredits": inp["maxCredits"],
                "courses": market["courses"],
                "sections": market["snapshot"],
                "held": held,
                "computedAt": now,
                "computedBy": to_object_id(actor["id"]),
            }
        },
        session=s,
    )
    if res.matched_count == 0:
        raise LostLock
    ops: list[UpdateOne] = []
    participants = {p["studentId"]: p for p in inp["participants"]}
    for r in results:
        sr = by_student[str(r["studentId"])]
        participant = participants[str(r["studentId"])]
        ops.append(
            UpdateOne(
                {"_id": r["_id"]},
                {
                    "$set": {
                        "tier": sr["tier"],
                        "token": sr["token"],
                        "position": sr["position"],
                        "picks": sr["picks"],
                        "unassigned": sr["unassigned"],
                        "seatsAtTurn": sr["seatsAtTurn"],
                        "penalty": sr["penalty"],
                        "truncated": sr["truncated"],
                        "tie": sr["tie"],
                        "fixed": participant["fixed"],
                        "scores": participant["scores"],
                        "apply": {
                            "status": "pending",
                            "sections": [{"sectionId": pk["sectionId"], "outcome": None} for pk in sr["picks"]],
                        },
                    }
                },
            )
        )
    if ops:
        await db["allocationresults"].bulk_write(ops, ordered=False, session=s)
    for sid, k in sorted(held.items()):
        res = await db["classsections"].update_one(
            {"_id": ObjectId(sid), "status": "open", "$expr": {"$lte": [{"$add": ["$enrolledCount", k]}, "$capacity"]}},
            {"$inc": {"enrolledCount": k}, "$currentDate": {"updatedAt": True}},
            session=s,
        )
        if res.matched_count == 0:
            raise SeatsChanged(sid)
    meta = {"participants": len(results), "heldSeats": sum(held.values()), "resultDigest": out["digest"]}
    await db["auditlogs"].insert_one(
        audit(actor, "admin.allocation_run", "AllocationRun", run["_id"], meta, ts), session=s
    )


# ---------------------------------------------------------------- 3. GHI KẾT QUẢ (1 người ghi, theo lô)


async def _acquire_writer(
    db: AsyncDatabase[Doc], run_id: ObjectId, token: str, now: datetime, statuses: tuple[str, ...]
) -> Doc | None:
    return await db["allocationruns"].find_one_and_update(
        {
            "_id": run_id,
            "status": {"$in": list(statuses)},
            "$or": [{"lock": None}, {"lock.heartbeatAt": {"$lt": now - LOCK_LEASE}}],
        },
        {"$set": {"lock": {"token": token, "heartbeatAt": now}}},
        return_document=ReturnDocument.AFTER,
    )


async def _mark_busy(db: AsyncDatabase[Doc], section_id: ObjectId) -> None:
    """Chạm `updatedAt` TRƯỚC khi 1 mục rời trạng thái "đang giữ" mà chỗ chưa trả (như hủy đăng ký — T6.05): "Đồng bộ
    sĩ số"
    đọc lớp trước lúc này → compare-and-set trượt; đọc sau → lớp chưa "yên" → bỏ qua."""
    await db["classsections"].update_one({"_id": section_id}, {"$currentDate": {"updatedAt": True}})


async def _record(db: AsyncDatabase[Doc], r: Doc, sid: str, outcome: Doc) -> Doc:
    """Ghi kết quả 1 mục — CAS `outcome: null → …`: đúng 1 lần (lần chạy lại / người ghi khác đã ghi → giữ nguyên)."""
    await db["allocationresults"].update_one(
        {"_id": r["_id"], "apply.sections": {"$elemMatch": {"sectionId": sid, "outcome": None}}},
        {"$set": {f"apply.sections.$.{k}": v for k, v in outcome.items()}},
    )
    return outcome


async def _give_back(db: AsyncDatabase[Doc], r: Doc, sid: str, outcome: Doc) -> Doc:
    """Không dùng chỗ giữ của mục này: đánh dấu bận → ghi kết quả (CAS) → RỒI mới trả chỗ. Sự cố giữa 2 bước = thừa 1
    chỗ
    (chiều an toàn, "Đồng bộ sĩ số" thu hồi sau); ngược lại (trả trước) thì lần chạy lại trả lần 2 → vượt sĩ số
    (review #2)."""
    section_id = ObjectId(sid)
    await _mark_busy(db, section_id)
    res = await db["allocationresults"].update_one(
        {"_id": r["_id"], "apply.sections": {"$elemMatch": {"sectionId": sid, "outcome": None}}},
        {"$set": {f"apply.sections.$.{k}": v for k, v in outcome.items()}},
    )
    if res.modified_count:
        await release_seat(db, section_id, "allocation.apply")
    return outcome


async def _allocated(db: AsyncDatabase[Doc], run: Doc, r: Doc, section_id: ObjectId) -> bool:
    """Chỗ giữ của mục này ĐÃ được dùng để ghi (AuditLog `enrollment.allocate` cùng transaction với Enrollment)."""
    hit = await db["auditlogs"].find_one(
        {
            "action": "enrollment.allocate",
            "targetId": section_id,
            "actorId": r["userId"],
            "metadata.periodId": str(run["periodId"]),
        },
        {"_id": 1},
    )
    return hit is not None


async def _settle_existing(db: AsyncDatabase[Doc], run: Doc, r: Doc, student: Doc, sid: str) -> Doc | None:
    """SV ĐÃ có Enrollment ở chính lớp này: ghi bằng chỗ giữ (lần trước / người ghi khác — theo AuditLog) = "already",
    KHÔNG trả chỗ; SV tự đăng ký thẳng (chỗ riêng) = "already_direct", trả chỗ giữ. Chưa có → None."""
    section_id = ObjectId(sid)
    existing = await db["enrollments"].find_one({"studentId": student["_id"], "classSectionId": section_id}, {"_id": 1})
    if existing is None:
        return None
    if await _allocated(db, run, r, section_id):
        return await _record(db, r, sid, {"outcome": "already", "enrollmentId": str(existing["_id"])})
    return await _give_back(db, r, sid, {"outcome": "already_direct", "enrollmentId": str(existing["_id"])})


async def _apply_section(db: AsyncDatabase[Doc], run: Doc, r: Doc, student: Doc, sid: str) -> Doc | None:
    """Ghi 1 lớp từ chỗ ĐÃ GIỮ; tự ghi kết quả mục (CAS). None = lỗi không rõ, KHÔNG có Enrollment → dừng lô, lần sau
    thử
    lại (chỗ giữ vẫn còn, mục vẫn `null`)."""
    section_id = ObjectId(sid)
    period_id = str(run["periodId"])
    settled = await _settle_existing(db, run, r, student, sid)
    if settled is not None:
        return settled
    if await _allocated(db, run, r, section_id):
        # đã ghi (dùng chỗ giữ) nhưng chưa kịp lưu kết quả, rồi SV tự hủy → chỗ đã trả theo đường hủy: KHÔNG ghi lại
        return await _record(
            db, r, sid, {"outcome": "already", "enrollmentId": None, "message": "Đã ghi, sinh viên tự hủy sau đó."}
        )
    loaded = await load_register_context(db, student, section_id)
    if not isinstance(loaded, RegisterContext):
        failure: Doc = {
            "outcome": "failed",
            "code": loaded.get("code") or "NOT_FOUND",
            "message": loaded.get("error", ""),
        }
        return await _give_back(db, r, sid, failure)
    counts = await db["classsections"].find_one({"_id": section_id}, {"enrolledCount": 1, "capacity": 1}) or {}
    held = {"enrolledCount": counts.get("enrolledCount", 0), "capacity": counts.get("capacity", 0)}
    try:
        enrollment_id, _ = await commit_with_held_seat(
            db, loaded, held, r["userId"], "system", "enrollment.allocate", period_id
        )
        return await _record(db, r, sid, {"outcome": "done", "enrollmentId": enrollment_id})
    except RuleError as e:
        failure = {"outcome": "failed", "code": e.violation["code"], "message": e.violation["message"]}
    except Exception as e:
        if not is_duplicate_key(e):
            logger.exception("[allocation.apply] lỗi không rõ khi ghi lớp %s", sid)
            try:
                exists = await db["enrollments"].find_one(
                    {"studentId": student["_id"], "classSectionId": section_id}, {"_id": 1}
                )
            except PyMongoError:
                return None
            return (
                await _record(db, r, sid, {"outcome": "done", "enrollmentId": str(exists["_id"])}) if exists else None
            )
        failure = {"outcome": "failed", "code": "DUPLICATE_COURSE", "message": "Bạn đã có lớp khác của học phần này."}
    # vi phạm luật / trùng khóa: có thể vì người ghi khác (khóa quá hạn) vừa ghi CHÍNH lớp này, hoặc SV vừa tự đăng ký
    # thẳng
    settled = await _settle_existing(db, run, r, student, sid)
    return settled if settled is not None else await _give_back(db, r, sid, failure)


def _result_notice(r: Doc, codes: dict[str, str]) -> tuple[str, str]:
    picks = r.get("picks") or []
    wanted = len(r["input"]["courses"])
    names = ", ".join(codes.get(pk["sectionId"], "?") for pk in picks)
    title = f"Kết quả đợt nguyện vọng: nhận {len(picks)}/{wanted} học phần"
    body = f"Lớp được xếp: {names}." if picks else "Bạn không nhận được học phần nào — xem lý do từng học phần."
    return title, body + " Xem chi tiết và tự kiểm tra bốc thăm ở trang Nguyện vọng."


async def apply_chunk(
    db: AsyncDatabase[Doc],
    run_id: str,
    actor: CurrentUser,
    now: datetime,
    *,
    budget_s: float = CHUNK_BUDGET_S,
    clock: Callable[[], float] = time.monotonic,
) -> Doc:
    oid = to_object_id(run_id)
    run = await db["allocationruns"].find_one({"_id": oid}) if oid else None
    if run is None:
        return err(RUN_NOT_FOUND, "NOT_FOUND")
    if run["status"] == "applied":
        return ok(await _progress(db, run, done=True))
    if run["status"] not in ACTIVE:
        return err("Lần chạy không ở trạng thái ghi được (đã dừng hoặc chưa phân bổ).", "BAD_STATE")
    token = secrets.token_hex(16)
    t0 = clock()
    locked = await _acquire_writer(db, run["_id"], token, now, ACTIVE)
    if locked is None:
        return ok(await _progress(db, run, busy=True))
    try:
        return await _apply_batch(db, run, locked, actor, now, token, t0, budget_s, clock)
    except Exception:
        await _release_writer(db, run["_id"], token)  # lô lỗi giữa chừng → nhả khóa NGAY (review L4), không đợi 5 phút
        raise


async def _release_writer(db: AsyncDatabase[Doc], run_id: ObjectId, token: str) -> None:
    try:
        await db["allocationruns"].update_one({"_id": run_id, "lock.token": token}, {"$set": {"lock": None}})
    except PyMongoError:
        logger.exception("[allocation] không nhả được khóa ghi của lần chạy %s", run_id)


async def _apply_batch(
    db: AsyncDatabase[Doc],
    run: Doc,
    locked: Doc,
    actor: CurrentUser,
    now: datetime,
    token: str,
    t0: float,
    budget_s: float,
    clock: Callable[[], float],
) -> Doc:
    if locked["status"] == "computed":
        await db["allocationruns"].update_one(
            {"_id": run["_id"], "lock.token": token}, {"$set": {"status": "applying"}}
        )
    codes = {sec["id"]: sec["code"] for sec in run.get("sections") or []}
    written = 0
    stalled = False
    finished = False
    lost = False
    paused = False
    deadline = t0 + budget_s
    slowest = 0.0  # bước (ghi 1 lớp / đánh dấu 1 SV) chậm nhất đã chạy trong lô → dự báo bước kế
    steps = 0

    def out_of_time() -> bool:
        # lô nào cũng chạy ≥ 1 bước (không đứng yên); sau đó chỉ bắt đầu bước mới nếu dự báo còn kịp hạn —
        # kiểm hạn ở đầu mỗi SV là chưa đủ: 1 SV có tới 10 lớp (đo M3 25/11: lô 12,6 s > 12 s)
        return steps > 0 and clock() + slowest > deadline

    while not out_of_time():
        r = await db["allocationresults"].find_one(
            {"runId": run["_id"], "apply.status": "pending"}, sort=[("position", 1)]
        )
        if r is None:
            finished = True
            break
        student = await db["students"].find_one({"_id": r["studentId"]}, {"cohort": 1, "majorId": 1, "status": 1})
        for entry in r["apply"]["sections"]:
            if entry.get("outcome") is not None:
                continue
            if out_of_time():
                paused = True  # hết giờ giữa chừng 1 SV: lớp đã ghi giữ nguyên, lô sau ghi tiếp từ lớp kế
                break
            began = clock()
            if student is None:
                gone: Doc = {"outcome": "failed", "code": "NOT_FOUND", "message": "Không còn hồ sơ sinh viên."}
                outcome: Doc | None = await _give_back(db, r, entry["sectionId"], gone)
            else:
                outcome = await _apply_section(db, run, r, student, entry["sectionId"])
            if outcome is None:
                stalled = True
                break
            beat = await db["allocationruns"].update_one(
                {"_id": run["_id"], "lock.token": token},
                {"$set": {"lock.heartbeatAt": now + timedelta(seconds=clock() - t0)}},
            )
            if beat.matched_count == 0:
                lost = True  # người khác đã giành khóa (quá hạn) → dừng NGAY, không ghi tiếp
                break
            steps += 1
            slowest = max(slowest, clock() - began)
        if stalled or lost or paused or out_of_time():
            break
        title, body = _result_notice(r, codes)

        async def mark(s: AsyncClientSession, r: Doc = r, title: str = title, body: str = body) -> bool:
            res = await db["allocationresults"].update_one(
                {"_id": r["_id"], "apply.status": "pending"},
                {"$set": {"apply.status": "applied", "apply.appliedAt": now}},
                session=s,
            )
            if res.modified_count == 0:
                return False
            # đúng 1 thông báo / SV: ghi CÙNG transaction với dấu "đã ghi" (notify ngoài transaction có thể trùng/mất)
            note = notification_doc(r["userId"], "allocation.result", title, now, body, "/sinh-vien/nguyen-vong")
            await db["notifications"].insert_one(note, session=s)
            return True

        began = clock()
        try:
            if await with_transaction(mark):
                written += 1
        except PyMongoError:
            logger.exception("[allocation.apply] không đánh dấu được SV đã ghi")
            stalled = True
            break
        steps += 1
        slowest = max(slowest, clock() - began)
    if lost:
        return ok(await _progress(db, run, busy=True, written=written, steps=steps))
    batch = {"by": to_object_id(actor["id"]), "at": now, "students": written}
    if finished:

        async def finish(s: AsyncClientSession) -> bool:
            res = await db["allocationruns"].update_one(
                {"_id": run["_id"], "status": "applying", "lock.token": token},
                {"$set": {"status": "applied", "appliedAt": now, "lock": None}, "$push": {"batches": batch}},
                session=s,
            )
            if res.modified_count == 0:
                return False
            meta = {"students": await _count(db, run["_id"], s)}
            await db["auditlogs"].insert_one(
                audit(actor, "admin.allocation_apply", "AllocationRun", run["_id"], meta), session=s
            )
            return True

        await with_transaction(finish)
    else:
        await db["allocationruns"].update_one(
            {"_id": run["_id"], "lock.token": token}, {"$set": {"lock": None}, "$push": {"batches": batch}}
        )
    fresh = await db["allocationruns"].find_one({"_id": run["_id"]}) or run
    return ok(
        await _progress(db, fresh, done=fresh["status"] == "applied", written=written, stalled=stalled, steps=steps)
    )


async def _count(db: AsyncDatabase[Doc], run_id: ObjectId, s: AsyncClientSession | None = None) -> int:
    return await db["allocationresults"].count_documents({"runId": run_id}, session=s)


async def _progress(
    db: AsyncDatabase[Doc],
    run: Doc,
    *,
    done: bool = False,
    busy: bool = False,
    written: int = 0,
    stalled: bool = False,
    steps: int = 0,
) -> dict[str, Any]:
    total = await _count(db, run["_id"])
    applied = await db["allocationresults"].count_documents({"runId": run["_id"], "apply.status": "applied"})
    failed = await db["allocationresults"].count_documents({"runId": run["_id"], "apply.sections.outcome": "failed"})
    return {
        "status": run["status"],
        "done": done,
        "busy": busy,
        "stalled": stalled,
        "written": written,
        # số bước (ghi 1 lớp / đánh dấu 1 SV) của lô — có tiến dù chưa SV nào xong trọn (review L9)
        "steps": steps,
        "applied": applied,
        "total": total,
        "failedStudents": failed,
    }


# ---------------------------------------------------------------- DỪNG GHI VÀ TRẢ CHỖ


async def stop(db: AsyncDatabase[Doc], run_id: str, actor: CurrentUser, now: datetime) -> Doc:
    """Dừng hẳn (không làm lại được): trả chỗ giữ của mọi lớp CHƯA ghi.
    Chạy lại (sau sự cố) không trả 2 lần (CAS từng lớp)."""
    oid = to_object_id(run_id)
    run = await db["allocationruns"].find_one({"_id": oid}) if oid else None
    if run is None:
        return err(RUN_NOT_FOUND, "NOT_FOUND")
    if run["status"] in ("applied", "undoing", "undone"):
        return err("Lần chạy đã ghi xong — không dừng được.", "BAD_STATE")
    compute_at = (run.get("computeLock") or {}).get("at")
    if run["status"] == "computing" and compute_at is not None and compute_at >= now - LOCK_LEASE:
        return err(
            "Đang phân bổ — đợi xong rồi mới dừng.", "BUSY"
        )  # khóa tính quá hạn = lệnh tính đã chết → dừng được (L2)
    if run["status"] != "stopped":
        token = secrets.token_hex(16)
        if await _acquire_writer(db, run["_id"], token, now, ("frozen", "computing", "computed", "applying")) is None:
            return err("Đang ghi ở nơi khác — đợi lô hiện tại xong rồi bấm lại.", "BUSY")

        async def tx(s: AsyncClientSession) -> bool:
            res = await db["allocationruns"].update_one(
                {"_id": run["_id"], "lock.token": token},
                {"$set": {"status": "stopped", "stoppedAt": now, "stoppedBy": to_object_id(actor["id"]), "lock": None}},
                session=s,
            )
            if res.modified_count == 0:
                return False
            meta = {"from": run["status"]}
            await db["auditlogs"].insert_one(
                audit(actor, "admin.allocation_stop", "AllocationRun", run["_id"], meta), session=s
            )
            return True

        try:
            stopped = await with_transaction(tx)
        except Exception:
            await _release_writer(db, run["_id"], token)
            raise
        if not stopped:
            return err("Đang ghi ở nơi khác — thử lại.", "BUSY")
    released = await release_unwritten(db, run["_id"], "released", "allocation.stop")
    await db["allocationresults"].update_many(
        {"runId": run["_id"], "apply.status": "pending"}, {"$set": {"apply.status": "stopped"}}
    )
    return ok({"released": released})


async def release_unwritten(db: AsyncDatabase[Doc], run_id: ObjectId, outcome: str, where: str) -> int:
    """Trả chỗ giữ của mọi lớp CHƯA ghi — CAS `outcome: null → <outcome>` rồi mới trả → chạy lại không trả 2 lần."""
    released = 0
    async for r in db["allocationresults"].find({"runId": run_id, "apply.sections.outcome": None}, {"apply": 1}):
        for entry in (r.get("apply") or {}).get("sections") or []:
            if entry.get("outcome") is not None:
                continue
            section_id = ObjectId(entry["sectionId"])
            await _mark_busy(db, section_id)  # rời "đang giữ" trước khi trả chỗ → đồng bộ sĩ số không chen vào được
            res = await db["allocationresults"].update_one(
                {"_id": r["_id"], "apply.sections": {"$elemMatch": {"sectionId": entry["sectionId"], "outcome": None}}},
                {"$set": {"apply.sections.$.outcome": outcome}},
            )
            if res.modified_count:
                await release_seat(db, section_id, where)
                released += 1
    return released


# ---------------------------------------------------------------- CHẠY THỬ (Monte Carlo — không lưu, không dữ liệu
# từng SV)


async def dry_run(db: AsyncDatabase[Doc], period_id: str, runs: int, now: datetime) -> Doc:
    oid = to_object_id(period_id)
    period = await db["preferenceperiods"].find_one({"_id": oid}) if oid else None
    if period is None:
        return err(PERIOD_NOT_FOUND, "NOT_FOUND")
    lease = await db["preferenceperiods"].update_one(
        {"_id": period["_id"], "$or": [{"dryRunUntil": None}, {"dryRunUntil": {"$lt": now}}]},
        {"$set": {"dryRunUntil": now + timedelta(seconds=DRY_RUN_BUDGET_S + 10)}},
    )
    if lease.modified_count == 0:
        return err("Đang chạy thử ở nơi khác — đợi vài giây.", "BUSY")
    try:
        wishes = await db["coursepreferences"].find({"periodId": period["_id"]}).to_list()
        if not wishes:
            return err("Chưa có nguyện vọng nào để chạy thử.", "NO_WISHES")
        students = {
            str(s["_id"]): s
            for s in await db["students"]
            .find({"_id": {"$in": [w["studentId"] for w in wishes]}}, {"cohort": 1})
            .to_list()
        }
        market = await load_market(db, period["semesterId"])
        ids = [w["studentId"] for w in wishes if str(w["studentId"]) in students]
        fixed, scores = await load_student_context(db, period["semesterId"], ids, market["courses"])
        rows = [
            {
                "studentId": w["studentId"],
                "cohort": students[str(w["studentId"])]["cohort"],
                "input": {"courses": wish_courses(w), "prefs": prefs_of(w), "receipt": w["receipt"]},
            }
            for w in wishes
            if str(w["studentId"]) in students
        ]
        inp: AllocationInput = {
            "seed": "",
            "priority": period.get("priority", "cohort"),
            "maxCredits": market["maxCredits"],
            "courses": market["courses"],
            "sections": market["sections"],
            "remaining": market["remaining"],
            "participants": build_participants(rows, fixed, scores),
        }
        seeds = [secrets.token_hex(32) for _ in range(runs)]  # KHÔNG lưu: không ai suy được khóa thật từ chạy thử
        deadline = time.monotonic() + DRY_RUN_BUDGET_S
        report = await asyncio.to_thread(demand_report, inp, seeds, should_stop=lambda: time.monotonic() > deadline)
    finally:
        await db["preferenceperiods"].update_one({"_id": period["_id"]}, {"$set": {"dryRunUntil": None}})
    course_by = {
        str(c["_id"]): c
        for c in await db["courses"]
        .find({"_id": {"$in": [ObjectId(c["courseId"]) for c in report["courses"]]}}, {"code": 1, "name": 1})
        .to_list()
    }
    code_of = {s["id"]: s["code"] for s in market["sections"]}
    return ok(
        {
            **report,
            "courses": [
                c
                | {
                    "code": course_by.get(c["courseId"], {}).get("code", "?"),
                    "name": course_by.get(c["courseId"], {}).get("name", ""),
                }
                for c in report["courses"]
            ],
            "sections": [s | {"code": code_of.get(s["sectionId"], "?")} for s in report["sections"]],
        }
    )


# ---------------------------------------------------------------- KIỂM TOÁN 6 bước


def _check(n: int, ok_: bool, label: str, detail: str, items: list[Any] | None = None) -> dict[str, Any]:
    return {"id": n, "ok": ok_, "label": label, "detail": detail, "items": items or []}


async def audit_run(db: AsyncDatabase[Doc], run_id: str) -> Doc:
    oid = to_object_id(run_id)
    run = await db["allocationruns"].find_one({"_id": oid}) if oid else None
    if run is None:
        return err(RUN_NOT_FOUND, "NOT_FOUND")
    if run["status"] in ("frozen", "computing") or run.get("computedAt") is None:
        return err("Chưa phân bổ — chưa có gì để kiểm toán.", "NOT_READY")  # kể cả dừng khi mới chốt (review #3)
    results = await db["allocationresults"].find({"runId": run["_id"]}).sort("position", 1).to_list()
    period_id = str(run["periodId"])
    checks: list[dict[str, Any]] = []

    bad_receipts = [
        r["position"]
        for r in results
        if r["input"]["commitmentSeen"] != run["commitment"]
        or receipt(
            r["input"]["nonce"],
            period_id,
            r["input"]["commitmentSeen"],
            wish_canonical(r["input"]["courses"], r["input"]["prefs"]),
        )
        != r["input"]["receipt"]
    ]
    checks.append(
        _check(
            1,
            not bad_receipts,
            "Biên nhận khớp nguyện vọng đã chốt",
            f"{len(results) - len(bad_receipts)}/{len(results)} biên nhận đúng",
            bad_receipts,
        )
    )

    receipts = sorted(r["input"]["receipt"] for r in results)
    ok2 = receipts == list(run.get("receipts") or []) and beacon(receipts) == run.get("beacon")
    checks.append(
        _check(
            2, ok2, "Dấu vân tay danh sách", f"H(danh sách {len(receipts)} biên nhận) {'khớp' if ok2 else 'KHÔNG khớp'}"
        )
    )

    secret = run.get("secret") or ""
    rnd = run.get("randomness") or {}
    seed_ok = commitment(secret) == run["commitment"] and lottery_seed(
        secret, run["beacon"], rnd.get("value", "")
    ) == run.get("seed")
    order = lottery_order(
        [
            cast(
                Participant, {"studentId": str(r["studentId"]), "cohort": r["cohort"], "receipt": r["input"]["receipt"]}
            )
            for r in results
        ],
        run.get("seed") or "",
        run.get("priority", "cohort"),
    )
    tokens_ok = all(
        lottery_token(run.get("seed") or "", r["input"]["receipt"]) == r.get("token") for r in results
    ) and [o["participant"]["studentId"] for o in order] == [str(r["studentId"]) for r in results]
    checks.append(
        _check(
            3,
            seed_ok and tokens_ok,
            "Mã cam kết · khóa bốc thăm · thứ tự lượt",
            "H(bí mật) = mã cam kết, khóa = H(bí mật, dấu vân tay, số công cộng), lượt = sắp theo (nhóm, mã lượt)"
            if seed_ok and tokens_ok
            else "Có giá trị không khớp công thức",
        )
    )

    stored: list[StudentResult] = [
        cast(
            StudentResult,
            {
                "studentId": str(r["studentId"]),
                "position": r["position"],
                "tier": r["tier"],
                "token": r["token"],
                "picks": r.get("picks") or [],
                "unassigned": r.get("unassigned") or [],
            },
        )
        for r in results
    ]
    stored_ok = result_digest(stored) == run.get("resultDigest")
    inp: AllocationInput = {
        "seed": run.get("seed") or "",
        "priority": run.get("priority", "cohort"),
        "maxCredits": run.get("maxCredits", 0),
        "courses": cast(list[OfferedCourse], run.get("courses") or []),
        "sections": cast(
            list[OfferedSection],
            [
                {
                    "id": s["id"],
                    "code": s["code"],
                    "courseId": s["courseId"],
                    "status": "open",
                    "schedule": s["schedule"],
                }
                for s in run.get("sections") or []
            ],
        ),
        "remaining": {s["id"]: s["remaining"] for s in run.get("sections") or []},
        "participants": [
            {
                "studentId": str(r["studentId"]),
                "cohort": r["cohort"],
                "receipt": r["input"]["receipt"],
                "courses": r["input"]["courses"],
                "prefs": r["input"]["prefs"],
                "fixed": r.get("fixed") or [],
                "scores": r.get("scores") or {},
            }
            for r in results
        ],
    }
    t0 = time.monotonic()
    recomputed = (await asyncio.to_thread(allocate, inp))["digest"]
    seconds = round(time.monotonic() - t0, 2)
    ok4 = stored_ok and recomputed == run.get("resultDigest")
    checks.append(
        _check(
            4,
            ok4,
            "Tính lại phân bổ cho cùng mã kết quả",
            f"tính lại {seconds} s: {'khớp' if recomputed == run.get('resultDigest') else 'LỆCH'} · kết quả đang lưu: "
            f"{'khớp' if stored_ok else 'BỊ SỬA'}",
        )
    )

    claimed: list[tuple[ObjectId, ObjectId, ObjectId]] = []
    for r in results:
        for e in (r.get("apply") or {}).get("sections") or []:
            if e.get("outcome") in ("done", "already") and e.get("enrollmentId"):
                claimed.append((ObjectId(e["enrollmentId"]), r["studentId"], ObjectId(e["sectionId"])))
    found = {
        d["_id"]: d
        for d in await db["enrollments"]
        .find({"_id": {"$in": [c[0] for c in claimed]}}, {"studentId": 1, "classSectionId": 1})
        .to_list()
    }
    missing = [
        str(c[0])
        for c in claimed
        if c[0] not in found or (found[c[0]]["studentId"], found[c[0]]["classSectionId"]) != (c[1], c[2])
    ]
    # Gđ 13 (RT14): Enrollment KHÔNG còn mà có nhật ký hủy (`enrollment.cancel` theo enrollmentId — SV tự hủy / PĐT hủy
    # lớp) = "đã hủy sau khi ghi", không phải can thiệp dữ liệu. Biến mất KHÔNG nhật ký → vẫn ĐỎ.
    gone = [m for m in missing if ObjectId(m) not in found]
    logged = (
        {
            str((a.get("metadata") or {}).get("enrollmentId"))
            for a in await db["auditlogs"]
            .find({"action": "enrollment.cancel", "metadata.enrollmentId": {"$in": gone}}, {"metadata.enrollmentId": 1})
            .to_list()
        }
        if gone
        else set[str]()
    )
    later = [m for m in missing if m in logged]
    missing = [m for m in missing if m not in logged]
    detail = f"{len(claimed) - len(missing) - len(later)}/{len(claimed)} có thật"
    if later:
        detail += f" · {len(later)} đã hủy sau khi ghi (có nhật ký hủy)"
    checks.append(_check(5, not missing, "Lớp đã ghi có Enrollment thật", detail, missing))

    failed = [
        {"position": r["position"], "sectionId": e["sectionId"], "code": e.get("code")}
        for r in results
        for e in (r.get("apply") or {}).get("sections") or []
        if e.get("outcome") == "failed"
    ]
    snap = {s["id"]: s for s in run.get("sections") or []}
    current = (
        await db["classsections"]
        .find({"_id": {"$in": [ObjectId(i) for i in snap]}}, {"code": 1, "capacity": 1, "status": 1, "schedule": 1})
        .to_list()
    )
    changed: list[dict[str, Any]] = []
    for c in current:
        s0 = snap[str(c["_id"])]
        what = []
        if c["capacity"] != s0["capacity"]:
            what.append(f"sĩ số {s0['capacity']} → {c['capacity']}")
        if (c.get("status") or "open") != s0["status"]:
            what.append(f"trạng thái {s0['status']} → {c.get('status')}")
        if [(x["dayOfWeek"], x["startPeriod"], x["endPeriod"], list(x["weeks"])) for x in c.get("schedule") or []] != [
            (x["dayOfWeek"], x["startPeriod"], x["endPeriod"], list(x["weeks"])) for x in s0["schedule"]
        ]:
            what.append("lịch học")
        if what:
            changed.append({"code": c["code"], "changes": what})
    missing_sections = [s["code"] for sid, s in snap.items() if sid not in {str(c["_id"]) for c in current}]
    changed += [{"code": code, "changes": ["lớp đã bị xóa"]} for code in missing_sections]
    checks.append(
        _check(
            6,
            not failed and not changed,
            "Lớp không ghi được · lớp bị sửa sau khi tính",
            f"{len(failed)} lớp không ghi được · {len(changed)} lớp đổi so với ảnh chụp lúc tính",
            failed + changed,
        )
    )
    return ok({"runStatus": run["status"], "checks": checks})


# ---------------------------------------------------------------- BẢNG KẾT QUẢ (chỉ khi xong / đã dừng)


async def list_results(
    db: AsyncDatabase[Doc], run_id: str, page: int, page_size: int, q: str = "", outcome: str = ""
) -> Doc:
    oid = to_object_id(run_id)
    run = await db["allocationruns"].find_one({"_id": oid}) if oid else None
    if run is None:
        return err(RUN_NOT_FOUND, "NOT_FOUND")
    if run["status"] not in ("applied", "stopped") or run.get("computedAt") is None:
        # trước khi ghi xong KHÔNG có bảng từng SV (PĐT chỉ thấy số tổng hợp — red team RT6); dừng trước khi phân bổ →
        # không có
        return err("Bảng kết quả từng sinh viên chỉ có khi đã ghi xong (hoặc đã dừng).", "NOT_READY")
    flt: Doc = {"runId": run["_id"]}
    if q:
        flt["studentCode"] = {"$regex": f"^{''.join(ch for ch in q if ch.isdigit())}"}
    if outcome == "failed":
        flt["apply.sections.outcome"] = "failed"
    elif outcome == "none":
        flt["picks"] = {"$size": 0}
    total = await db["allocationresults"].count_documents(flt)
    docs = (
        await db["allocationresults"]
        .find(flt)
        .sort("position", 1)
        .skip((page - 1) * page_size)
        .limit(page_size)
        .to_list()
    )
    names = {
        s["_id"]: s.get("fullName", "")
        for s in await db["students"].find({"_id": {"$in": [d["studentId"] for d in docs]}}, {"fullName": 1}).to_list()
    }
    codes = {s["id"]: s["code"] for s in run.get("sections") or []}
    course_ids = list({ObjectId(c["courseId"]) for d in docs for c in d["input"]["courses"]})
    course_by = {
        str(c["_id"]): c for c in await db["courses"].find({"_id": {"$in": course_ids}}, {"code": 1}).to_list()
    }
    items = []
    for d in docs:
        outcomes = {e["sectionId"]: e for e in (d.get("apply") or {}).get("sections") or []}
        items.append(
            {
                "position": d["position"],
                "studentCode": d["studentCode"],
                "fullName": names.get(d["studentId"], ""),
                "tier": d["tier"],
                "wanted": len(d["input"]["courses"]),
                "picks": [
                    {
                        "courseCode": course_by.get(pk["courseId"], {}).get("code", "?"),
                        "sectionCode": codes.get(pk["sectionId"], "?"),
                        "outcome": outcomes.get(pk["sectionId"], {}).get("outcome"),
                        "message": outcomes.get(pk["sectionId"], {}).get("message"),
                    }
                    for pk in d.get("picks") or []
                ],
                "unassigned": [
                    {"courseCode": course_by.get(u["courseId"], {}).get("code", "?")} | unassigned_view(u, course_by)
                    for u in d.get("unassigned") or []
                ],
                "applyStatus": (d.get("apply") or {}).get("status"),
            }
        )
    return ok(paginated(items, total, page, page_size))
