"""NGUYỆN VỌNG CỦA SINH VIÊN (Gđ 12) — lưu / rút / trạng thái / kết quả / dữ liệu tự kiểm bốc thăm.

- Lưu: chỉ trong [mở, đóng) của đợt; SV thuộc đối tượng + đang học; ≤ số học phần tối đa; mỗi học phần phải mở lớp trong
  học kỳ của ĐỢT (không phải học kỳ "hiện tại" lúc xem — RT15); lớp chấp nhận thuộc đúng học phần + đang mở; server
  kiểm lại luật 2 (tiên quyết) và luật 5 (đã có lớp của học phần). Tối đa `PREFERENCE_SAVES_PER_HOUR` lần/giờ/SV.
- Mỗi lần lưu: nonce 128 bit MỚI → biên nhận mới (SV tải tệp biên nhận để tự kiểm sau này — mã lượt băm từ biên nhận).
- Xem trước "nếu bạn bốc thăm lượt đầu": `best_bundle` trên chỗ còn HIỆN TẠI, 20.000 nút + 300 ms (đo T12.01: tối đa
  302 ms).
- Kết quả từng SV CHỈ khi lần chạy đã ghi xong (`applied`) hoặc đã dừng (`stopped` — hiện các lớp đã ghi); dữ liệu kiểm
  chứng bốc thăm CHỈ khi `applied`. Trước đó chỉ tiến độ (red team RT1/RT6).
"""

import asyncio
import time
from datetime import datetime, timedelta
from typing import Any

from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase

from app.allocation.bundle import PREVIEW_NODE_LIMIT, best_bundle, build_market
from app.allocation.lottery import ALGORITHM_VERSION, new_nonce, receipt, wish_canonical
from app.allocation.types import Participant, Prefs, Unassigned, WishCourse
from app.core.config import settings
from app.core.counters import hit
from app.core.db import Doc
from app.core.result import ApiError, err, ok
from app.domain.datetime_vn import VN_TZ
from app.rules import StudentInfo, check_prerequisites, is_student_eligible
from app.schemas.auth import CurrentUser
from app.schemas.common import iso_js, to_object_id
from app.schemas.preference import PreferenceInput
from app.services import public_randomness
from app.services.allocation_input import load_market, load_student_context
from app.services.preference_period_service import PERIOD_NOT_FOUND, applied_count
from app.services.registration_period_service import period_status

PREVIEW_BUDGET_S = 0.3
SAVE_LIMIT_MESSAGE = "Bạn đã lưu quá nhiều lần trong 1 giờ — thử lại sau."

REASON_TEXT = {
    "CLASS_NOT_AVAILABLE": "Học phần không có lớp nào bạn chấp nhận đang mở.",
    "DUPLICATE_COURSE": "Bạn đã có lớp của học phần này.",
    "CLASS_FULL": "Mọi lớp bạn chấp nhận đã hết chỗ khi đến lượt bạn.",
    "CREDIT_LIMIT_EXCEEDED": "Vượt số tín chỉ tối đa của học kỳ (tính cả các học phần ưu tiên cao hơn đã nhận).",
    "SEARCH_LIMIT": "Hệ thống chưa kịp thử hết các cách xếp lớp (giới hạn tìm kiếm).",
}


async def student_of(db: AsyncDatabase[Doc], actor: CurrentUser) -> Doc | None:
    user_id = to_object_id(actor["id"])
    if actor["role"] != "student" or user_id is None:
        return None
    return await db["students"].find_one(
        {"userId": user_id}, {"userId": 1, "studentCode": 1, "fullName": 1, "cohort": 1, "majorId": 1, "status": 1}
    )


def student_info(s: Doc) -> StudentInfo:
    return {
        "id": str(s["_id"]),
        "cohort": s["cohort"],
        "majorId": str(s["majorId"]),
        "status": s.get("status") or "dang-hoc",
    }


def eligible(period: Doc, s: Doc) -> bool:
    return is_student_eligible(
        {
            "id": str(period["_id"]),
            "name": period["name"],
            "openAt": period["openAt"],
            "closeAt": period["closeAt"],
            "cancelDeadline": None,
            "targetCohorts": list(period.get("targetCohorts") or []),
            "targetMajorIds": [str(m) for m in period.get("targetMajorIds") or []],
        },
        student_info(s),
    )


def wish_courses(doc: Doc) -> list[WishCourse]:
    return [
        {"courseId": str(c["courseId"]), "sectionIds": [str(x) for x in c.get("sectionIds") or []]}
        for c in doc.get("courses") or []
    ]


def prefs_of(doc: Doc) -> Prefs:
    p = doc.get("prefs") or {}
    return {
        "avoidEarly": bool(p.get("avoidEarly")),
        "avoidEvening": bool(p.get("avoidEvening")),
        "compactDays": bool(p.get("compactDays")),
        "freeDay": p.get("freeDay"),
        "minimizeGaps": bool(p.get("minimizeGaps")),
    }


def wish_view(doc: Doc) -> dict[str, Any]:
    courses, prefs = wish_courses(doc), prefs_of(doc)
    return {
        "courses": courses,
        "prefs": prefs,
        "nonce": doc["nonce"],
        "receipt": doc["receipt"],
        "commitmentSeen": doc["commitmentSeen"],
        "wishCanonical": wish_canonical(courses, prefs),
        "updatedAt": iso_js(doc["updatedAt"]),
    }


def period_public(d: Doc, now: datetime) -> dict[str, Any]:
    return {
        "id": str(d["_id"]),
        "name": d["name"],
        "openAt": iso_js(d["openAt"]),
        "closeAt": iso_js(d["closeAt"]),
        "targetCohorts": list(d.get("targetCohorts") or []),
        "priority": d.get("priority", "cohort"),
        "maxCourses": d.get("maxCourses", 10),
        "commitment": d["lotteryCommitment"],
        "status": period_status(d["openAt"], d["closeAt"], now),
    }


def run_public(run: Doc, applied: int, my_receipt: str | None) -> dict[str, Any]:
    """Phần CÔNG KHAI của lần chạy cho SV: chốt lúc nào, bao nhiêu người, dấu vân tay, vòng số công cộng,
    tiến độ ghi."""
    rnd = run.get("randomness") or {}
    r = rnd.get("round")
    return {
        "status": run["status"],
        "frozenAt": iso_js(run["frozenAt"]),
        "participants": len(run.get("receipts") or []),
        "beacon": run.get("beacon"),
        "randomness": {
            "mode": rnd.get("mode"),
            "round": r,
            "roundTime": iso_js(rnd["roundTime"]) if rnd.get("roundTime") else None,
            "link": public_randomness.round_link(r) if rnd.get("mode") == "drand" and r else None,
        },
        "included": my_receipt is not None and my_receipt in set(run.get("receipts") or []),
        "progress": {"applied": applied, "total": len(run.get("receipts") or [])},
    }


async def _pick_period(db: AsyncDatabase[Doc], s: Doc, now: datetime) -> tuple[Doc, Doc] | None:
    semester = await db["semesters"].find_one({"isCurrent": True}, {"code": 1, "name": 1, "maxCredits": 1})
    if semester is None:
        return None
    docs = [d for d in await db["preferenceperiods"].find({"semesterId": semester["_id"]}).to_list() if eligible(d, s)]
    if not docs:
        return None
    # đang mở (mới mở nhất) > đã đóng (mới đóng nhất) > sắp mở (sớm nhất); hòa giờ → đợt tạo sau cùng (_id) — tất định
    opened = [d for d in docs if d["openAt"] <= now < d["closeAt"]]
    if opened:
        return max(opened, key=lambda d: (d["openAt"], d["_id"])), semester
    closed = [d for d in docs if d["closeAt"] <= now]
    if closed:
        return max(closed, key=lambda d: (d["closeAt"], d["_id"])), semester
    upcoming = [d for d in docs if now < d["openAt"]]
    return min(upcoming, key=lambda d: (d["openAt"], str(d["_id"]))), semester


async def get_current_state(db: AsyncDatabase[Doc], actor: CurrentUser, now: datetime) -> dict[str, Any] | None:
    s = await student_of(db, actor)
    if s is None:
        return None
    picked = await _pick_period(db, s, now)
    if picked is None:
        return None
    period, semester = picked
    wish, run = await asyncio.gather(
        db["coursepreferences"].find_one({"periodId": period["_id"], "studentId": s["_id"]}),
        db["allocationruns"].find_one({"periodId": period["_id"]}),
    )
    out: dict[str, Any] = {
        "period": period_public(period, now),
        "semester": {
            "id": str(semester["_id"]),
            "code": semester["code"],
            "name": semester["name"],
            "maxCredits": semester["maxCredits"],
        },
        "wish": wish_view(wish) if wish else None,
        "run": None,
        "result": None,
        "serverNow": iso_js(now),
    }
    if run is not None:
        applied = await applied_count(db, run["_id"])
        mine = await db["allocationresults"].find_one({"runId": run["_id"], "studentId": s["_id"]})
        out["run"] = run_public(run, applied, mine["input"]["receipt"] if mine else None)
        if run["status"] == "applied" and mine is not None:
            out["result"] = {
                "position": mine["position"],
                "total": len(run.get("receipts") or []),
                "tier": mine["tier"],
                "received": len(mine.get("picks") or []),
                "wanted": len(mine["input"]["courses"]),
            }
    return out


def _hour_key(now: datetime) -> tuple[str, datetime]:
    local = now.astimezone(VN_TZ).replace(minute=0, second=0, microsecond=0)
    return local.strftime("%Y-%m-%dT%H"), (local + timedelta(hours=1)).astimezone(now.tzinfo)


async def save_preference(
    db: AsyncDatabase[Doc], actor: CurrentUser, period_id: str, data: PreferenceInput, now: datetime
) -> Doc:
    oid = to_object_id(period_id)
    period = await db["preferenceperiods"].find_one({"_id": oid}) if oid else None
    if period is None:
        return err(PERIOD_NOT_FOUND, "NOT_FOUND")
    s = await student_of(db, actor)
    if s is None:
        return err("Chỉ tài khoản sinh viên mới nộp được nguyện vọng.", "FORBIDDEN")
    status = period_status(period["openAt"], period["closeAt"], now)
    if status == "upcoming":
        return err("Chưa đến thời gian nộp nguyện vọng.", "PERIOD_NOT_OPEN")
    if status == "closed":
        return err("Đợt nguyện vọng đã đóng.", "PERIOD_CLOSED")
    if (s.get("status") or "dang-hoc") != "dang-hoc":
        return err("Chỉ sinh viên đang học mới nộp được nguyện vọng.", "NOT_ELIGIBLE")
    if not eligible(period, s):
        return err("Bạn không thuộc đối tượng của đợt nguyện vọng này (khóa/ngành).", "NOT_ELIGIBLE")
    if len(data.courses) > period.get("maxCourses", 10):
        return err(f"Tối đa {period.get('maxCourses', 10)} học phần trong 1 nguyện vọng.", "TOO_MANY_COURSES")
    key, until = _hour_key(now)
    if not await hit(db, f"pref:{s['_id']}:{key}", settings.preference_saves_per_hour, until):
        raise ApiError(429, SAVE_LIMIT_MESSAGE, "PREFERENCE_LIMIT")

    semester_id: ObjectId = period["semesterId"]
    market = await load_market(db, semester_id)
    course_by = {c["id"]: c for c in market["courses"]}
    open_by: dict[str, set[str]] = {}
    for sec in market["sections"]:
        open_by.setdefault(sec["courseId"], set()).add(sec["id"])
    code_of = {sec["id"]: sec["code"] for sec in market["sections"]}
    courses: list[WishCourse] = []
    for w in data.courses:
        cid = str(ObjectId(w.courseId))
        if cid not in course_by:
            return err("Có học phần không mở lớp trong học kỳ này. Vui lòng tải lại trang.", "CLASS_NOT_AVAILABLE")
        picked = [str(ObjectId(x)) for x in w.sectionIds]
        if any(x not in open_by[cid] for x in picked):
            return err(f"Có lớp không thuộc học phần {course_by[cid]['code']} hoặc không còn mở.", "INVALID_SECTION")
        courses.append({"courseId": cid, "sectionIds": sorted(picked)})
    fixed, scores = await load_student_context(db, semester_id, [s["_id"]], market["courses"])
    mine_fixed = fixed.get(str(s["_id"]), [])
    for c in courses:
        course = course_by[c["courseId"]]
        result = check_prerequisites(course["prerequisites"], scores.get(str(s["_id"]), {}))
        if result["ok"] is False:
            return err(f"{course['code']}: {result['message']}", "PREREQUISITE_NOT_MET")
        same = next((f for f in mine_fixed if f["courseId"] == c["courseId"]), None)
        if same is not None:
            return err(
                f"Bạn đã đăng ký học phần {course['code']} ở lớp {code_of.get(same['sectionId'], '?')} — "
                "bỏ học phần này khỏi nguyện vọng.",
                "DUPLICATE_COURSE",
            )

    prefs: Prefs = {
        "avoidEarly": data.prefs.avoidEarly,
        "avoidEvening": data.prefs.avoidEvening,
        "compactDays": data.prefs.compactDays,
        "freeDay": data.prefs.freeDay,
        "minimizeGaps": data.prefs.minimizeGaps,
    }
    nonce = new_nonce()
    wish = wish_canonical(courses, prefs)
    commit = period["lotteryCommitment"]
    rcpt = receipt(nonce, str(period["_id"]), commit, wish)
    await db["coursepreferences"].update_one(
        {"periodId": period["_id"], "studentId": s["_id"]},
        {
            "$set": {
                "semesterId": semester_id,
                "userId": s["userId"],
                "courses": [
                    {"courseId": ObjectId(c["courseId"]), "sectionIds": [ObjectId(x) for x in c["sectionIds"]]}
                    for c in courses
                ],
                "prefs": prefs,
                "nonce": nonce,
                "receipt": rcpt,
                "commitmentSeen": commit,
                "updatedAt": now,
            },
            "$setOnInsert": {"createdAt": now},
        },
        upsert=True,
    )
    preview = await _preview(market, courses, prefs, mine_fixed, scores.get(str(s["_id"]), {}), s)
    return ok(
        {
            "receipt": rcpt,
            "nonce": nonce,
            "wishCanonical": wish,
            "commitmentSeen": commit,
            "updatedAt": iso_js(now),
            "preview": preview,
        }
    )


async def _preview(
    market: Any, courses: list[WishCourse], prefs: Prefs, fixed: Any, scores: dict[str, float], s: Doc
) -> dict[str, Any]:
    """Xem trước "nếu bạn bốc thăm lượt đầu": gói tốt nhất trên chỗ còn HIỆN TẠI
    (không ràng buộc gì — chỉ để SV hiểu nguyện vọng của mình)."""
    participant: Participant = {
        "studentId": str(s["_id"]),
        "cohort": s["cohort"],
        "receipt": "",
        "courses": courses,
        "prefs": prefs,
        "fixed": fixed,
        "scores": scores,
    }
    built = build_market(market["courses"], market["sections"], market["maxCredits"])
    deadline = time.monotonic() + PREVIEW_BUDGET_S
    b = await asyncio.to_thread(
        best_bundle,
        participant,
        built,
        market["remaining"],
        node_limit=PREVIEW_NODE_LIMIT,
        should_stop=lambda: time.monotonic() > deadline,
        detect_ties=False,
    )
    code_of = {sec["id"]: sec for sec in market["sections"]}
    course_of = {c["id"]: c for c in market["courses"]}
    return {
        "picks": [
            {
                "courseId": pk["courseId"],
                "sectionId": pk["sectionId"],
                "sectionCode": code_of[pk["sectionId"]]["code"],
                "schedule": code_of[pk["sectionId"]]["schedule"],
            }
            for pk in b["picks"]
        ],
        "unassigned": [unassigned_view(u, course_of) for u in b["unassigned"]],
        "penalty": b["penalty"],
        "truncated": b["truncated"],
    }


def unassigned_view(u: Unassigned, course_of: dict[str, Any]) -> dict[str, Any]:
    """Lý do KHÔNG nhận 1 học phần — mã + câu tiếng Việt (sinh ở 1 nơi cho trang SV, PĐT, CSV)."""
    code = u["code"]
    if code == "PREREQUISITE_NOT_MET":
        text = u.get("message", "Chưa đạt học phần tiên quyết.")
    elif code == "SCHEDULE_CONFLICT":
        others = [course_of.get(x, {}).get("code", "?") for x in u.get("conflictCourseIds", [])]
        if u.get("conflictFixed"):
            text = "Mọi lớp còn chỗ đều trùng lịch với lớp bạn đã đăng ký."
        elif others:
            text = f"Luôn trùng lịch với {', '.join(others)} (ưu tiên cao hơn, đã nhận)."
        else:
            text = "Không xếp được cùng các học phần ưu tiên cao hơn đã nhận (trùng lịch)."
    else:
        text = REASON_TEXT.get(code, code)
    return {"courseId": u["courseId"], "code": code, "message": text}


async def withdraw_preference(db: AsyncDatabase[Doc], actor: CurrentUser, period_id: str, now: datetime) -> Doc:
    oid = to_object_id(period_id)
    period = await db["preferenceperiods"].find_one({"_id": oid}, {"openAt": 1, "closeAt": 1}) if oid else None
    if period is None:
        return err(PERIOD_NOT_FOUND, "NOT_FOUND")
    s = await student_of(db, actor)
    if s is None:
        return err("Chỉ tài khoản sinh viên mới rút được nguyện vọng.", "FORBIDDEN")
    status = period_status(period["openAt"], period["closeAt"], now)
    if status != "open":
        return err(
            "Ngoài thời gian nộp nguyện vọng — không rút được.",
            "PERIOD_CLOSED" if status == "closed" else "PERIOD_NOT_OPEN",
        )
    res = await db["coursepreferences"].delete_one({"periodId": period["_id"], "studentId": s["_id"]})
    if res.deleted_count == 0:
        return err("Bạn chưa nộp nguyện vọng ở đợt này.", "NOT_FOUND")
    return ok({"withdrawn": True})


async def _my_result(db: AsyncDatabase[Doc], actor: CurrentUser, period_id: str) -> tuple[Doc, Doc, Doc] | Doc:
    oid = to_object_id(period_id)
    run = await db["allocationruns"].find_one({"periodId": oid}) if oid else None
    if run is None or run["status"] not in ("applied", "stopped") or run.get("computedAt") is None:
        # Chưa ghi xong → không lộ kết quả từng người (người thua có thể đi chen bằng đăng ký thẳng — RT1);
        # dừng khi mới chốt (chưa phân bổ) → không có kết quả nào (review #3)
        return err("Chưa có kết quả — Phòng Đào tạo đang xử lý đợt nguyện vọng.", "NOT_READY")
    s = await student_of(db, actor)
    mine = await db["allocationresults"].find_one({"runId": run["_id"], "studentId": s["_id"]}) if s else None
    if s is None or mine is None:
        return err("Bạn không có nguyện vọng trong đợt này.", "NOT_FOUND")
    return run, s, mine


async def get_result(db: AsyncDatabase[Doc], actor: CurrentUser, period_id: str) -> Doc:
    found = await _my_result(db, actor, period_id)
    if isinstance(found, dict):
        return found
    run, _s, mine = found
    course_ids = [ObjectId(c["courseId"]) for c in mine["input"]["courses"]]
    sections = {sec["id"]: sec for sec in run.get("sections") or []}
    courses = {
        str(c["_id"]): c
        for c in await db["courses"].find({"_id": {"$in": course_ids}}, {"code": 1, "name": 1, "credits": 1}).to_list()
    }
    picks = {pk["courseId"]: pk["sectionId"] for pk in mine.get("picks") or []}
    reasons = {u["courseId"]: u for u in mine.get("unassigned") or []}
    outcomes = {o["sectionId"]: o for o in (mine.get("apply") or {}).get("sections") or []}
    seats = mine.get("seatsAtTurn") or {}
    rows: list[dict[str, Any]] = []
    for c in mine["input"]["courses"]:
        cid = c["courseId"]
        course = courses.get(cid, {})
        accepted = c["sectionIds"] or [sid for sid, sec in sections.items() if sec["courseId"] == cid]
        row: dict[str, Any] = {
            "courseId": cid,
            "code": course.get("code", "?"),
            "name": course.get("name", ""),
            "credits": course.get("credits", 0),
            "seatsAtTurn": [
                {"sectionId": sid, "code": sections.get(sid, {}).get("code", "?"), "seats": seats.get(sid, 0)}
                for sid in accepted
                if sid in seats
            ],
        }
        if cid in picks:
            sid = picks[cid]
            sec = sections.get(sid, {})
            outcome = outcomes.get(sid, {})
            row |= {
                "status": "received",
                "section": {"id": sid, "code": sec.get("code", "?"), "schedule": sec.get("schedule", [])},
                "apply": outcome.get("outcome"),
                "applyMessage": outcome.get("message"),
            }
        else:
            reason: Unassigned = reasons.get(cid) or {"courseId": cid, "code": "CLASS_FULL"}
            view = unassigned_view(reason, courses)
            row |= {"status": "unassigned", "code": view["code"], "message": view["message"]}
        rows.append(row)
    return ok(
        {
            "runStatus": run["status"],
            "position": mine["position"],
            "total": len(run.get("receipts") or []),
            "tier": mine["tier"],
            "received": len(picks),
            "wanted": len(mine["input"]["courses"]),
            "courses": rows,
            "resultDigest": run.get("resultDigest") if run["status"] == "applied" else None,
            "algorithm": run.get("algorithmVersion", ALGORITHM_VERSION),
        }
    )


async def get_verification(db: AsyncDatabase[Doc], actor: CurrentUser, period_id: str) -> Doc:
    """Dữ liệu để SV TỰ KIỂM bốc thăm 6 bước (claude-02 mục 9) — chỉ khi đã ghi xong, chỉ cho người tham gia."""
    found = await _my_result(db, actor, period_id)
    if isinstance(found, dict):
        return found
    run, _s, mine = found
    if run["status"] != "applied":
        return err("Lần chạy đã dừng giữa chừng — không công bố dữ liệu kiểm chứng.", "NOT_READY")
    order = (
        await db["allocationresults"]
        .find({"runId": run["_id"]}, {"tier": 1, "token": 1, "position": 1})
        .sort("position", 1)
        .to_list()
    )
    tiers: list[dict[str, Any]] = []
    for r in order:
        if not tiers or tiers[-1]["tier"] != r["tier"]:
            tiers.append({"tier": r["tier"], "tokens": []})
        tiers[-1]["tokens"].append(r["token"])
    rnd = run.get("randomness") or {}
    return ok(
        {
            "periodId": str(run["periodId"]),
            "algorithm": run.get("algorithmVersion", ALGORITHM_VERSION),
            "priority": run.get("priority", "cohort"),
            "commitment": run["commitment"],
            "secret": run.get("secret"),
            "receipts": list(run.get("receipts") or []),
            "beacon": run.get("beacon"),
            "randomness": {
                "mode": rnd.get("mode"),
                "round": rnd.get("round"),
                "value": rnd.get("value", ""),
                "link": public_randomness.round_link(rnd["round"])
                if rnd.get("mode") == "drand" and rnd.get("round")
                else None,
            },
            "seed": run.get("seed"),
            "tiers": tiers,
            "me": {
                "tier": mine["tier"],
                "token": mine["token"],
                "position": mine["position"],
                "receipt": mine["input"]["receipt"],
                "nonce": mine["input"]["nonce"],
                "commitmentSeen": mine["input"]["commitmentSeen"],
                "wishCanonical": wish_canonical(mine["input"]["courses"], mine["input"]["prefs"]),
            },
            "resultDigest": run.get("resultDigest"),
        }
    )
