"""KỊCH BẢN ĐỢT NGUYỆN VỌNG cho buổi bảo vệ + E2E (Gđ 12) — dùng qua `python -m app.scripts.testkit preference-*`.

- `preference_demo`: đợt cho K2024 KTPM (38 SV gồm SV demo `2451010001` — SV demo TỰ nộp lúc bảo vệ), sinh nguyện
  vọng cho 37 SV còn lại từ học phần trong kế hoạch (thứ tự + sở thích ngẫu nhiên CÓ HẠT GIỐNG, 40% ghim 1 lớp đông
  → thiếu chỗ thật). "Thế giới đóng": DỜI đợt trực tiếp trùng đối tượng ra sau giờ đóng + 1 ngày, lưu ngày gốc vào
  `restore`.
- `preference_close`: đóng đợt NGAY (giờ đóng = bây giờ − 3 phút) để E2E chốt được không phải chờ; nguyện vọng lưu
  sau mốc đó được LÙI giờ lưu về trước giờ đóng (CHỈ kịch bản kiểm thử làm vậy).
- `preference_undo`: trả ngày gốc đợt trực tiếp TRƯỚC (hủy đăng ký cần cửa sổ hủy) → hủy từng Enrollment đã ghi bằng
  `cancel_enrollment` (đường lõi: đánh dấu bận, AuditLog, chuyển chỗ hàng chờ) → trả chỗ giữ của lớp chưa ghi → xóa
  thông báo, kết quả, lần chạy, nguyện vọng, đợt. Chạy lại an toàn (mỗi bước idempotent).
Chỉ chạy trên DB `dkhp` / `dkhp_pytest` (DB khác cần `--force`). Tên đợt KHÔNG có chữ "demo"; E2E dùng tiền tố "[E2E] ".
"""

import random
from datetime import UTC, datetime, timedelta
from typing import Any

from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase

from app.core.db import Doc
from app.domain.constants import semester_index_of
from app.domain.datetime_vn import to_datetime_input_vn
from app.rules import check_prerequisites
from app.schemas.auth import CurrentUser
from app.schemas.preference import PreferenceInput, PreferencePeriodInput
from app.services import allocation_service, preference_period_service, preference_service
from app.services.allocation_input import load_market, load_student_context
from app.services.enrollment_service import cancel_enrollment, release_seat

DEMO_STUDENT = "2451010001"
DEMO_MAJOR = "7480103"
DEMO_COHORT = 2024
RNG_SEED = 20261125
PIN_CROWDED = 0.5  # tỉ lệ nguyện vọng ghim lớp đông của học phần (xem preference_demo)
SAFE_DBS = frozenset({"dkhp", "dkhp_pytest"})
TESTKIT_ACTOR: CurrentUser = {
    "id": "000000000000000000000000",
    "name": "testkit",
    "username": "testkit",
    "role": "admin",
}


def guard_db(name: str, force: bool) -> None:
    if name not in SAFE_DBS and not force:
        raise SystemExit(f"Từ chối chạy kịch bản nguyện vọng trên DB '{name}' (chỉ {sorted(SAFE_DBS)}; cần --force).")


def _minute(d: datetime) -> datetime:
    return d.replace(second=0, microsecond=0)


def crowded_section(secs: list[Any], remaining: dict[str, int]) -> str | None:
    """Lớp "đông" của 1 học phần = lớp còn ÍT chỗ nhất (kể cả đã đầy — SV vẫn hay ghim lớp đông); hòa → mã lớp nhỏ hơn.
    Kịch bản ghim lớp này (không phải lớp đầu danh sách) → có thiếu chỗ THẬT, bốc thăm thật sự quyết định ai được lớp.
    Học phần chỉ 1 lớp → None (ghim không có nghĩa)."""
    if len(secs) < 2:
        return None
    return min(secs, key=lambda sec: (remaining.get(sec["id"], 0), sec["code"]))["id"]


async def _shift_direct_periods(
    db: AsyncDatabase[Doc],
    semester_id: ObjectId,
    cohorts: list[int],
    majors: list[ObjectId],
    open_at: datetime,
    close_at: datetime,
) -> list[Doc]:
    """Dời MỌI đợt trực tiếp trùng đối tượng còn chạm vào [mở, …) ra sau giờ đóng + 1 ngày. Trả ngày gốc để trả lại."""
    restore: list[Doc] = []
    for d in await db["registrationperiods"].find({"semesterId": semester_id, "closeAt": {"$gt": open_at}}).to_list():
        if not preference_period_service.audiences_overlap(
            cohorts, majors, list(d.get("targetCohorts") or []), list(d.get("targetMajorIds") or [])
        ):
            continue
        length = max(d["closeAt"] - d["openAt"], timedelta(days=7))
        new_open = close_at + timedelta(days=1)
        await db["registrationperiods"].update_one(
            {"_id": d["_id"]},
            {"$set": {"openAt": new_open, "closeAt": new_open + length, "cancelDeadline": new_open + length}},
        )
        restore.append(
            {"id": d["_id"], "openAt": d["openAt"], "closeAt": d["closeAt"], "cancelDeadline": d.get("cancelDeadline")}
        )
    return restore


async def preference_demo(
    db: AsyncDatabase[Doc],
    *,
    state: str = "open",
    tag: str | None = None,
    now: datetime | None = None,
    major_code: str = DEMO_MAJOR,
    cohort: int = DEMO_COHORT,
    exclude: tuple[str, ...] = (DEMO_STUDENT,),
) -> dict[str, Any]:
    now = now or datetime.now(UTC)
    if await db["preferenceperiods"].find_one({"createdBy": "testkit", "tag": tag}, {"_id": 1}):
        raise SystemExit("Còn đợt nguyện vọng của kịch bản cũ — chạy `testkit preference-undo` trước.")
    # Gđ 13: kịch bản hủy lớp đang đóng đợt trực tiếp → 2 kịch bản cùng dời 1 đợt sẽ trả sai ngày gốc (red team RT10)
    if await db["registrationperiods"].find_one({"testkitRestore": {"$exists": True}}, {"_id": 1}):
        raise SystemExit("Kịch bản hủy lớp đang đóng đợt — `npm run demo:huy-lop:reset` (class-cancel-reopen) trước.")
    semester = await db["semesters"].find_one({"isCurrent": True})
    major = await db["majors"].find_one({"code": major_code})
    if semester is None or major is None:
        raise SystemExit("Thiếu học kỳ hiện tại hoặc ngành — chạy `npm run seed` trước.")
    if state == "closed":
        open_at, close_at = _minute(now - timedelta(days=2)), _minute(now - timedelta(minutes=3))
    else:
        open_at, close_at = _minute(now - timedelta(minutes=10)), _minute(now + timedelta(days=2))
    restore = await _shift_direct_periods(db, semester["_id"], [cohort], [major["_id"]], open_at, close_at)
    name = f"{'[E2E] ' if tag == 'e2e' else ''}Đợt nguyện vọng {semester['name']}"
    data = PreferencePeriodInput(
        semesterId=str(semester["_id"]),
        name=name,
        openAt=to_datetime_input_vn(open_at),
        closeAt=to_datetime_input_vn(close_at),
        targetCohorts=[cohort],
        targetMajorIds=[str(major["_id"])],
        priority="cohort",
        maxCourses=10,
    )
    created = await preference_period_service.save_period(
        db, None, data, TESTKIT_ACTOR, now, created_by="testkit", tag=tag
    )
    if created["ok"] is not True:
        for r in restore:  # không tạo được → trả lại ngày đợt trực tiếp
            await db["registrationperiods"].update_one(
                {"_id": r["id"]},
                {"$set": {"openAt": r["openAt"], "closeAt": r["closeAt"], "cancelDeadline": r["cancelDeadline"]}},
            )
        raise SystemExit(f"Không tạo được đợt: {created['error']}")
    period_id = created["data"]["id"]
    await db["preferenceperiods"].update_one({"_id": ObjectId(period_id)}, {"$set": {"restore": restore}})

    students = (
        await db["students"]
        .find({"majorId": major["_id"], "cohort": cohort, "status": "dang-hoc", "studentCode": {"$nin": list(exclude)}})
        .sort("studentCode", 1)
        .to_list()
    )
    market = await load_market(db, semester["_id"])
    fixed, scores = await load_student_context(db, semester["_id"], [s["_id"] for s in students], market["courses"])
    offered = {c["id"]: c for c in market["courses"]}
    sections_of: dict[str, list[Any]] = {}
    for sec in market["sections"]:
        sections_of.setdefault(sec["courseId"], []).append(sec)
    index = semester_index_of(cohort, semester["academicYear"], semester["term"])
    curriculum = await db["curriculums"].find_one({"majorId": major["_id"], "cohort": cohort})
    plan = [
        str(c["courseId"])
        for sem in (curriculum or {}).get("semesters") or []
        if sem.get("index") == index
        for c in sem.get("courses") or []
    ]
    candidates = [c for c in plan if c in offered] or sorted(offered)
    rng = random.Random(RNG_SEED)
    at = now if state != "closed" else close_at - timedelta(minutes=10)
    saved = 0
    for s in students:
        mine = {f["courseId"] for f in fixed.get(str(s["_id"]), [])}
        ok_courses = [
            c
            for c in candidates
            if c not in mine and check_prerequisites(offered[c]["prerequisites"], scores.get(str(s["_id"]), {}))["ok"]
        ]
        if not ok_courses:
            continue
        chosen = rng.sample(ok_courses, rng.randint(min(3, len(ok_courses)), min(6, len(ok_courses))))
        wish: list[dict[str, Any]] = []
        for c in chosen:
            secs = sections_of.get(c, [])
            crowded = crowded_section(secs, market["remaining"])
            # 50% ghim lớp đông (kế hoạch: 40% với giả định 37 SV) — seed thật chỉ còn 10 SV có học phần
            # để nộp (27/37 đã đăng ký đủ), chỉ 2 lớp khan hiếm → 40% cho 1 HP thiếu chỗ, 50% cho SE3005 + SE3006
            pinned = [crowded] if crowded is not None and rng.random() < PIN_CROWDED else []
            wish.append({"courseId": c, "sectionIds": pinned})
        prefs = {
            "avoidEarly": rng.random() < 0.3,
            "avoidEvening": rng.random() < 0.6,
            "compactDays": rng.random() < 0.5,
            "freeDay": rng.choice([None, None, None, 7, 3]),
            "minimizeGaps": rng.random() < 0.5,
        }
        actor: CurrentUser = {
            "id": str(s["userId"]),
            "name": s["fullName"],
            "username": s["studentCode"],
            "role": "student",
        }
        res = await preference_service.save_preference(
            db,
            actor,
            period_id,
            PreferenceInput.model_validate({"courses": wish, "prefs": prefs}),
            at,
        )
        saved += res["ok"] is True
    return {"periodId": period_id, "name": name, "state": state, "wishes": saved, "shifted": len(restore)}


async def _select(db: AsyncDatabase[Doc], tag: str | None, period_id: str | None, all_: bool) -> list[Doc]:
    if period_id:
        doc = await db["preferenceperiods"].find_one({"_id": ObjectId(period_id)})
        return [doc] if doc else []
    flt: Doc = {"createdBy": "testkit"} if all_ else {"createdBy": "testkit", "tag": tag}
    return await db["preferenceperiods"].find(flt).to_list()


async def preference_close(
    db: AsyncDatabase[Doc], *, tag: str | None = None, period_id: str | None = None, now: datetime | None = None
) -> dict[str, Any]:
    now = now or datetime.now(UTC)
    close_at = now - timedelta(minutes=3)
    closed = 0
    for p in await _select(db, tag, period_id, False):
        if p.get("runId"):
            continue
        await db["preferenceperiods"].update_one(
            {"_id": p["_id"]},
            {"$set": {"closeAt": close_at, "openAt": min(p["openAt"], close_at - timedelta(minutes=1))}},
        )
        # CHỈ kịch bản kiểm thử: nguyện vọng vừa lưu (sau mốc đóng mới) coi như nộp trước giờ đóng
        await db["coursepreferences"].update_many(
            {"periodId": p["_id"], "updatedAt": {"$gte": close_at}},
            {"$set": {"updatedAt": close_at - timedelta(seconds=1)}},
        )
        closed += 1
    return {"closed": closed}


async def preference_undo(
    db: AsyncDatabase[Doc],
    *,
    tag: str | None = None,
    period_id: str | None = None,
    all_: bool = False,
    now: datetime | None = None,
) -> dict[str, Any]:
    now = now or datetime.now(UTC)
    started = datetime.now(UTC) - timedelta(seconds=1)  # thông báo "đã hủy" do CHÍNH lần hoàn tác này sinh ra
    out = {"periods": 0, "cancelled": 0, "released": 0, "restored": 0}
    for p in await _select(db, tag, period_id, all_):
        # 1) ngày gốc đợt trực tiếp TRƯỚC: hủy đăng ký (đường lõi) cần cửa sổ hủy của đợt trực tiếp
        for r in p.get("restore") or []:
            await db["registrationperiods"].update_one(
                {"_id": r["id"]},
                {"$set": {"openAt": r["openAt"], "closeAt": r["closeAt"], "cancelDeadline": r["cancelDeadline"]}},
            )
            out["restored"] += 1
        await db["preferenceperiods"].update_one({"_id": p["_id"]}, {"$set": {"restore": []}})
        run = await db["allocationruns"].find_one({"periodId": p["_id"]})
        if run is not None:
            await db["allocationruns"].update_one({"_id": run["_id"]}, {"$set": {"status": "undoing", "lock": None}})
            results = await db["allocationresults"].find({"runId": run["_id"]}).to_list()
            for r in results:
                for e in (r.get("apply") or {}).get("sections") or []:
                    if e.get("outcome") not in ("done", "already") or not e.get("enrollmentId"):
                        continue
                    out["cancelled"] += await _cancel(db, ObjectId(e["enrollmentId"]), now)
            # 2) chỗ giữ của lớp CHƯA ghi (CAS từng lớp → chạy lại không trả 2 lần)
            out["released"] += await allocation_service.release_unwritten(db, run["_id"], "released", "testkit.undo")
            # chỉ thông báo của LẦN CHẠY NÀY (review L10): kết quả phân bổ + "đã hủy đăng ký" do CHÍNH lần hoàn tác
            # này sinh ra (đường hủy của lõi) — để lại thì E2E chạy sau thấy 2 thông báo trùng tên (cổng 25/11)
            undo_notices = {
                "userId": {"$in": [r["userId"] for r in results]},
                "$or": [
                    {"type": "allocation.result", "createdAt": {"$gte": run["frozenAt"]}},
                    {"type": "enrollment.cancelled", "createdAt": {"$gte": started}},
                ],
            }
            await db["notifications"].delete_many(undo_notices)
            await db["allocationruns"].update_one({"_id": run["_id"]}, {"$set": {"status": "undone"}})
            await db["allocationresults"].delete_many({"runId": run["_id"]})
            await db["allocationruns"].delete_one({"_id": run["_id"]})
        await db["coursepreferences"].delete_many({"periodId": p["_id"]})
        await db["preferenceperiods"].delete_one({"_id": p["_id"]})
        out["periods"] += 1
    return out


async def _cancel(db: AsyncDatabase[Doc], enrollment_id: ObjectId, now: datetime) -> int:
    """Hủy 1 Enrollment do lần chạy ghi — qua `cancel_enrollment` (lõi); ngoài cửa sổ hủy (DB kiểm thử) → xóa + trả
    chỗ."""
    enr = await db["enrollments"].find_one({"_id": enrollment_id})
    if enr is None:
        return 0
    student = await db["students"].find_one({"_id": enr["studentId"]}, {"userId": 1, "fullName": 1, "studentCode": 1})
    if student is None:
        return 0
    actor: CurrentUser = {
        "id": str(student["userId"]),
        "name": student.get("fullName", ""),
        "username": student.get("studentCode", ""),
        "role": "student",
    }
    res = await cancel_enrollment(db, actor, str(enr["classSectionId"]), now)
    if res["ok"] is True:
        return 1
    gone = await db["enrollments"].delete_one({"_id": enrollment_id})
    if gone.deleted_count:
        await release_seat(db, enr["classSectionId"], "testkit.undo")
        # luật 7: mọi lượt hủy có nhật ký — kể cả đường dự phòng của công cụ kiểm thử (review L10)
        await db["auditlogs"].insert_one(
            {
                "actorId": student["userId"],
                "actorRole": "system",
                "action": "enrollment.cancel",
                "targetType": "ClassSection",
                "targetId": enr["classSectionId"],
                "metadata": {"enrollmentId": str(enrollment_id), "by": "testkit.undo"},
                "createdAt": now,
            }
        )
        return 1
    return 0
