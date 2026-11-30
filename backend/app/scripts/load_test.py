"""TEST TẢI k6 (T3.05) — bản Python của `scripts/load/{prepare,verify,cleanup,shared}.ts` (T6.06). Kịch bản k6
(`tests/load/register.js`) giữ nguyên.

  npm run load:prepare   SAU `npm run seed` + `npm run build` (mặc định 200 SV ảo, lớp tranh chấp 50 chỗ, máy chủ :3200)
  npm run load:race | load:mixed
  npm run load:verify    đối chiếu DB sau khi chạy k6
  npm run load:cleanup   dọn toàn bộ dữ liệu ZZL… + tệp phiên (kể cả đợt nguyện vọng tải)
Đợt nguyện vọng (Gđ 12): load:prefs-prepare → load:preferences (k6: 200 SV lưu cùng lúc) → load:prefs-allocate
(đóng → chốt → tính + giữ chỗ → ghi hết, đo từng bước) → load:prefs-verify → load:cleanup.

Mọi dữ liệu mang mã "ZZL…" (SV, học phần, lớp) → dọn sạch được, không đụng dữ liệu demo.
Khác bản TS: phiên của 200 SV cấp THẲNG trong DB (đúng định dạng phiên backend) thay vì đăng nhập 200 lần (mỗi lần băm
scrypt ~0,36 s) — kịch bản đo ĐĂNG KÝ, không đo đăng nhập.
"""

import asyncio
import json
import os
import sys
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path
from urllib.parse import quote

from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase

from app.core.db import Doc, close_client, get_database
from app.core.security import hash_password
from app.domain.datetime_vn import to_datetime_input_vn
from app.repositories.indexes import ensure_indexes
from app.schemas.preference import PreferencePeriodInput
from app.scripts.preference_kit import (  # pyright: ignore[reportPrivateUsage]
    TESTKIT_ACTOR,
    _shift_direct_periods,  # pyright: ignore[reportPrivateUsage]
    preference_close,
    preference_undo,
)
from app.seed import DEMO_PASSWORD
from app.services import allocation_service, preference_period_service
from app.services.admin_common import timestamp
from app.services.auth_service import _create_session, credential_doc  # pyright: ignore[reportPrivateUsage]

REPO = Path(__file__).resolve().parents[3]
SESSIONS_FILE = REPO / "tests" / "load" / ".sessions.json"
PREFS_FILE = REPO / "tests" / "load" / ".prefs.json"
PREF_TAG = "load"
PREF_COHORT = 2099  # khóa ảo: không trùng đối tượng của SV seed
PREF_COURSES = 6
PREF_CAPACITY = int(os.environ.get("PREF_CAPACITY", "25"))  # 6 HP × 2 lớp × 25 = 300 chỗ cho 600 lượt muốn (khan 0,5)
LOAD_STUDENTS = int(os.environ.get("LOAD_STUDENTS", "200"))
RACE_CAPACITY = int(os.environ.get("RACE_CAPACITY", "50"))  # kịch bản (a): 200 SV tranh 50 chỗ
MIXED_CAPACITY = 500  # kịch bản (b): lớp đủ rộng để đăng ký/hủy liên tục mà không đầy
RACE_COURSE, MIXED_COURSE, RACE_SECTION = "ZZL101", "ZZL102", "ZZL101-01"
MIXED_SECTION_COUNT = 20  # kịch bản (b): SV chia đều nhiều lớp
SUNDAY = 8


def mixed_section_code(i: int) -> str:
    return f"{MIXED_COURSE}-{i + 1:02d}"


def find_action_id(exported_name: str, filename: str = "src/server/actions/enrollment.ts") -> str:
    """Id Server Action do Next sinh lúc build (đọc manifest của bản build `.next`). Build lại → chạy lại prepare."""
    manifest_file = REPO / ".next" / "server" / "server-reference-manifest.json"
    try:
        manifest = json.loads(manifest_file.read_text(encoding="utf-8"))
    except FileNotFoundError:
        raise SystemExit("Chưa có bản build. Chạy `npm run build` trước.") from None
    for action_id, v in (manifest.get("node") or {}).items():
        if v.get("filename") == filename and v.get("exportedName") == exported_name:
            return action_id
    raise SystemExit(f"Không tìm thấy Server Action {exported_name} trong bản build.")


async def cleanup(db: AsyncDatabase[Doc]) -> dict[str, int]:
    """Xóa toàn bộ dữ liệu ZZL: đăng ký, nhật ký, lớp, học phần, hồ sơ SV, tài khoản + phiên (+ đợt nguyện vọng tải)."""
    await preference_undo(db, tag=PREF_TAG)
    courses = [c["_id"] for c in await db["courses"].find({"code": {"$regex": "^ZZL"}}, {"_id": 1}).to_list()]
    sections = [s["_id"] for s in await db["classsections"].find({"courseId": {"$in": courses}}, {"_id": 1}).to_list()]
    students = await db["students"].find({"studentCode": {"$regex": "^ZZL"}}, {"_id": 1, "userId": 1}).to_list()
    student_ids = [s["_id"] for s in students]
    user_ids = [s["userId"] for s in students]
    enrollments = await db["enrollments"].delete_many(
        {"$or": [{"classSectionId": {"$in": sections}}, {"studentId": {"$in": student_ids}}]}
    )
    await db["auditlogs"].delete_many(
        {"$or": [{"targetType": "ClassSection", "targetId": {"$in": sections}}, {"actorId": {"$in": user_ids}}]}
    )
    await db["waitlistentries"].delete_many({"classSectionId": {"$in": sections}})
    await db["notifications"].delete_many({"userId": {"$in": user_ids}})
    await db["classsections"].delete_many({"_id": {"$in": sections}})
    await db["courses"].delete_many({"_id": {"$in": courses}})
    await db["students"].delete_many({"_id": {"$in": student_ids}})
    for col, flt in (("auth_sessions", "userId"), ("account", "userId"), ("user", "_id")):
        await db[col].delete_many({flt: {"$in": user_ids}})
    return {"students": len(students), "enrollments": enrollments.deleted_count}


async def _students(db: AsyncDatabase[Doc], cohort: int, major_id: ObjectId, ts: datetime, now: datetime) -> list[str]:
    """Tạo LOAD_STUDENTS SV ZZL0001… (tài khoản + hồ sơ) + phiên đăng nhập cấp sẵn → danh sách cookie."""
    password_hash = await hash_password(DEMO_PASSWORD)
    cookies: list[str] = []
    for i in range(LOAD_STUDENTS):
        code = f"ZZL{i + 1:04d}"
        name = f"Sinh Viên Tải {code}"
        user = {
            "name": name, "email": f"{code.lower()}@load.lotrinh.test", "emailVerified": True,
            "username": code.lower(), "displayUsername": code, "role": "student", "createdAt": ts, "updatedAt": ts,
        }  # fmt: skip
        uid = (await db["user"].insert_one(user)).inserted_id
        await db["account"].insert_one(credential_doc(uid, password_hash, ts))
        await db["students"].insert_one(
            {
                "userId": uid,
                "studentCode": code,
                "fullName": name,
                "majorId": major_id,
                "cohort": cohort,
                "className": "",
                "status": "dang-hoc",
                "enrollmentRevision": 0,
                "createdAt": ts,
                "updatedAt": ts,
            }
        )
        token, _ = await _create_session(db, uid, now)
        cookies.append(f"lt_session={quote(token, safe='')}; lt_role=student")

    return cookies


async def prepare(db: AsyncDatabase[Doc]) -> None:
    base_url = os.environ.get("BASE_URL", "http://localhost:3200")
    register_id = find_action_id("registerClassAction")
    cancel_id = find_action_id("cancelEnrollmentAction")
    await ensure_indexes(db)
    removed = await cleanup(db)
    if removed["students"]:
        print(f"Đã dọn dữ liệu ZZL cũ: {removed['students']} SV, {removed['enrollments']} lượt đăng ký")

    semester = await db["semesters"].find_one({"isCurrent": True})
    if semester is None:
        raise SystemExit("Chưa có học kỳ hiện tại — chạy `npm run seed` trước.")
    now = datetime.now(UTC)
    period = await db["registrationperiods"].find_one(
        {"semesterId": semester["_id"], "openAt": {"$lte": now}, "closeAt": {"$gt": now}}
    )
    if period is None:
        raise SystemExit("Học kỳ hiện tại không có đợt đăng ký đang mở.")
    if period.get("cancelDeadline") and period["cancelDeadline"] <= now:
        raise SystemExit("Đợt đăng ký đã quá hạn hủy — kịch bản (b) cần hủy được.")
    cohort = (period.get("targetCohorts") or [2024])[0]
    major_ids = period.get("targetMajorIds") or []
    major_id = major_ids[0] if major_ids else (await db["majors"].find_one({}, {"_id": 1}) or {}).get("_id")
    if major_id is None:
        raise SystemExit("Chưa có ngành nào — chạy `npm run seed` trước.")

    ts = timestamp()
    weeks = list(range(1, 16))
    race_course, mixed_course = ObjectId(), ObjectId()
    course_defaults = {"facultyId": None, "description": "", "prerequisites": [], "isActive": True}
    await db["courses"].insert_many(
        [
            {"_id": race_course, "code": RACE_COURSE, "name": "Học phần test tải (tranh chấp)", "credits": 3},
            {"_id": mixed_course, "code": MIXED_COURSE, "name": "Học phần test tải (hỗn hợp)", "credits": 2},
        ]
    )
    await db["courses"].update_many(
        {"_id": {"$in": [race_course, mixed_course]}}, {"$set": {**course_defaults, "createdAt": ts, "updatedAt": ts}}
    )

    def section(code: str, course: ObjectId, capacity: int, start: int) -> Doc:
        slot = {"dayOfWeek": SUNDAY, "startPeriod": start, "endPeriod": start + 2, "weeks": weeks, "room": ""}
        return {
            "_id": ObjectId(), "semesterId": semester["_id"], "courseId": course, "code": code, "lecturerId": None,
            "capacity": capacity, "enrolledCount": 0, "minToOpen": 15, "schedule": [slot], "status": "open",
            "createdAt": ts, "updatedAt": ts,
        }  # fmt: skip

    race = section(RACE_SECTION, race_course, RACE_CAPACITY, 13)
    mixed = [section(mixed_section_code(i), mixed_course, MIXED_CAPACITY, 10) for i in range(MIXED_SECTION_COUNT)]
    await db["classsections"].insert_many([race, *mixed])

    print(f"Tạo {LOAD_STUDENTS} tài khoản SV (khóa {cohort}, học kỳ {semester['code']}) + phiên đăng nhập…")
    cookies = await _students(db, cohort, major_id, ts, now)
    fixture = {
        "baseUrl": base_url,
        "registerActionId": register_id,
        "cancelActionId": cancel_id,
        "raceSectionId": str(race["_id"]),
        "mixedSectionIds": [str(m["_id"]) for m in mixed],
        "raceCapacity": RACE_CAPACITY,
        "cookies": cookies,
    }
    SESSIONS_FILE.parent.mkdir(parents=True, exist_ok=True)
    SESSIONS_FILE.write_text(json.dumps(fixture), encoding="utf-8")
    print(f"✔ Xong: {len(cookies)} phiên → tests/load/.sessions.json")
    print(
        f"  {RACE_SECTION} sĩ số {RACE_CAPACITY} · {mixed_section_code(0)}…{MIXED_SECTION_COUNT} sĩ số "
        f"{MIXED_CAPACITY} · máy chủ {base_url}"
    )


async def _stats(db: AsyncDatabase[Doc], code: str) -> dict[str, int]:
    section = await db["classsections"].find_one({"code": code})
    if section is None:
        raise SystemExit(f"Không thấy lớp {code} — chạy load:prepare trước.")
    sid = section["_id"]
    return {
        "capacity": section["capacity"],
        "enrolledCount": section["enrolledCount"],
        "enrollments": await db["enrollments"].count_documents({"classSectionId": sid}),
        "registered": await db["auditlogs"].count_documents({"targetId": sid, "action": "enrollment.register"}),
        "cancelled": await db["auditlogs"].count_documents({"targetId": sid, "action": "enrollment.cancel"}),
    }


async def verify(db: AsyncDatabase[Doc]) -> int:
    """ZZL101-01: sĩ số = Enrollment = nhật ký đăng ký = capacity (không vượt, không mất lượt);
    ZZL102-01…20 (từng lớp): sĩ số = Enrollment = đăng ký − hủy (đăng ký/hủy song song không lệch số)."""
    failed = 0

    def check(name: str, ok: bool, detail: str) -> None:
        nonlocal failed
        failed += 0 if ok else 1
        print(f"  {'✔' if ok else '✘'} {name} — {detail}")

    race = await _stats(db, RACE_SECTION)
    per = [await _stats(db, mixed_section_code(i)) for i in range(MIXED_SECTION_COUNT)]
    mixed = {k: sum(m[k] for m in per) for k in ("enrolledCount", "enrollments", "registered", "cancelled")}
    skewed = sum(
        1 for m in per if m["enrolledCount"] != m["enrollments"] or m["registered"] - m["cancelled"] != m["enrollments"]
    )
    print(f"(a) {RACE_SECTION}")
    check("Không vượt sĩ số", race["enrolledCount"] <= race["capacity"], f"{race['enrolledCount']}/{race['capacity']}")
    check("Lấp đầy đúng sĩ số", race["enrolledCount"] == race["capacity"], f"{race['enrolledCount']} thành công")
    check("Sĩ số khớp số bản ghi Enrollment", race["enrolledCount"] == race["enrollments"],
          f"{race['enrolledCount']} = {race['enrollments']}")  # fmt: skip
    check(
        "Mỗi lượt thành công có 1 nhật ký", race["registered"] == race["enrollments"], f"{race['registered']} nhật ký"
    )
    print(f"(b) {mixed_section_code(0)}…{MIXED_SECTION_COUNT} ({len(per)} lớp)")
    check("Từng lớp: sĩ số = Enrollment = đăng ký − hủy", skewed == 0, f"{skewed} lớp lệch")
    check("Tổng sĩ số khớp số bản ghi Enrollment", mixed["enrolledCount"] == mixed["enrollments"],
          f"{mixed['enrolledCount']} = {mixed['enrollments']}")  # fmt: skip
    check("Nhật ký đăng ký − hủy = số Enrollment", mixed["registered"] - mixed["cancelled"] == mixed["enrollments"],
          f"{mixed['registered']} − {mixed['cancelled']} = {mixed['enrollments']}")  # fmt: skip
    print(f"✘ {failed} kiểm tra không đạt" if failed else "✔ Dữ liệu nhất quán sau test tải")
    print(json.dumps({"race": race, "mixed": {"sections": len(per), **mixed}}))
    return 1 if failed else 0


# ---------------------------------------------------------------- ĐỢT NGUYỆN VỌNG (Gđ 12)


async def prefs_prepare(db: AsyncDatabase[Doc]) -> None:
    """200 SV ZZL (khóa ảo 2099) + 6 học phần ZZL201… × 2 lớp (mỗi HP 1 ngày khác nhau → không trùng lịch) +
    đợt nguyện vọng ĐANG MỞ cho đúng nhóm đó (đợt trực tiếp trùng đối tượng dời ra sau — thế giới đóng)
    → tests/load/.prefs.json."""
    base_url = os.environ.get("BASE_URL", "http://localhost:3200")
    save_id = find_action_id("savePreferenceAction", "src/server/actions/preference.ts")
    await ensure_indexes(db)
    removed = await cleanup(db)
    if removed["students"]:
        print(f"Đã dọn dữ liệu ZZL cũ: {removed['students']} SV")
    semester = await db["semesters"].find_one({"isCurrent": True})
    major = await db["majors"].find_one({}, {"_id": 1})
    if semester is None or major is None:
        raise SystemExit("Chưa có học kỳ hiện tại / ngành — chạy `npm run seed` trước.")
    now = datetime.now(UTC)
    ts = timestamp()
    courses: list[Doc] = []
    sections: list[Doc] = []
    for k in range(PREF_COURSES):
        cid = ObjectId()
        courses.append(
            {
                "_id": cid,
                "code": f"ZZL2{k + 1:02d}",
                "name": f"Học phần tải nguyện vọng {k + 1}",
                "credits": 3,
                "facultyId": None,
                "description": "",
                "prerequisites": [],
                "isActive": True,
                "createdAt": ts,
                "updatedAt": ts,
            }
        )
        for j, start in enumerate((1, 7)):
            slot = {
                "dayOfWeek": 2 + k,
                "startPeriod": start,
                "endPeriod": start + 2,
                "weeks": list(range(1, 16)),
                "room": "",
            }
            sections.append(
                {
                    "_id": ObjectId(),
                    "semesterId": semester["_id"],
                    "courseId": cid,
                    "code": f"ZZL2{k + 1:02d}-0{j + 1}",
                    "lecturerId": None,
                    "capacity": PREF_CAPACITY,
                    "enrolledCount": 0,
                    "minToOpen": 0,
                    "schedule": [slot],
                    "status": "open",
                    "createdAt": ts,
                    "updatedAt": ts,
                }
            )
    await db["courses"].insert_many(courses)
    await db["classsections"].insert_many(sections)
    print(f"Tạo {LOAD_STUDENTS} SV (khóa {PREF_COHORT}) + phiên đăng nhập…")
    cookies = await _students(db, PREF_COHORT, major["_id"], ts, now)
    open_at = (now - timedelta(minutes=5)).replace(second=0, microsecond=0)
    close_at = (now + timedelta(hours=3)).replace(second=0, microsecond=0)
    restore = await _shift_direct_periods(db, semester["_id"], [PREF_COHORT], [major["_id"]], open_at, close_at)
    data = PreferencePeriodInput(
        semesterId=str(semester["_id"]),
        name="[TẢI] Đợt nguyện vọng ZZL",
        openAt=to_datetime_input_vn(open_at),
        closeAt=to_datetime_input_vn(close_at),
        targetCohorts=[PREF_COHORT],
        targetMajorIds=[str(major["_id"])],
        priority="none",
        maxCourses=PREF_COURSES,
    )
    created = await preference_period_service.save_period(
        db, None, data, TESTKIT_ACTOR, now, created_by="testkit", tag=PREF_TAG
    )
    if created["ok"] is not True:
        raise SystemExit(f"Không tạo được đợt nguyện vọng: {created['error']} (thiếu LOTTERY_KEY?)")
    period_id = created["data"]["id"]
    await db["preferenceperiods"].update_one({"_id": ObjectId(period_id)}, {"$set": {"restore": restore}})
    fixture = {
        "baseUrl": base_url,
        "saveActionId": save_id,
        "periodId": period_id,
        "courses": [
            {"courseId": str(c["_id"]), "sectionIds": [str(x["_id"]) for x in sections if x["courseId"] == c["_id"]]}
            for c in courses
        ],
        "cookies": cookies,
    }
    PREFS_FILE.parent.mkdir(parents=True, exist_ok=True)
    PREFS_FILE.write_text(json.dumps(fixture), encoding="utf-8")
    print(f"✔ Xong: đợt {period_id} · {len(cookies)} phiên → tests/load/.prefs.json · dời {len(restore)} đợt trực tiếp")


async def _pref_period(db: AsyncDatabase[Doc]) -> Doc:
    period = await db["preferenceperiods"].find_one({"createdBy": "testkit", "tag": PREF_TAG})
    if period is None:
        raise SystemExit("Chưa có đợt nguyện vọng tải — chạy load:prefs-prepare trước.")
    return period


async def prefs_allocate(db: AsyncDatabase[Doc]) -> None:
    """Đóng → chốt → (chờ vòng số công cộng) → tính + GIỮ CHỖ → ghi theo lô tới hết → kiểm toán; đo từng bước."""
    period = await _pref_period(db)
    wishes = await db["coursepreferences"].count_documents({"periodId": period["_id"]})
    await preference_close(db, tag=PREF_TAG)
    t = time.perf_counter()
    fr = await allocation_service.freeze(db, str(period["_id"]), TESTKIT_ACTOR, datetime.now(UTC))
    if fr["ok"] is not True:
        raise SystemExit(f"Chốt lỗi: {fr['error']}")
    freeze_s = time.perf_counter() - t
    run_id = fr["data"]["runId"]
    waited = time.perf_counter()
    while True:
        t = time.perf_counter()
        co = await allocation_service.compute(db, run_id, TESTKIT_ACTOR, datetime.now(UTC))
        if co["ok"] is True:
            break
        if co.get("code") != "TOO_EARLY" or time.perf_counter() - waited > 90:
            raise SystemExit(f"Phân bổ lỗi: {co['error']}")
        await asyncio.sleep(3)  # chờ vòng drand (≈ 30 s sau lúc chốt)
    compute_s = time.perf_counter() - t
    wait_s = t - waited
    batches: list[tuple[float, int]] = []
    total = time.perf_counter()
    while True:
        t = time.perf_counter()
        ap = await allocation_service.apply_chunk(db, run_id, TESTKIT_ACTOR, datetime.now(UTC))
        if ap["ok"] is not True:
            raise SystemExit(f"Ghi lỗi: {ap['error']}")
        batches.append((time.perf_counter() - t, ap["data"]["written"]))
        if ap["data"]["done"]:
            break
    apply_s = time.perf_counter() - total
    audit = await allocation_service.audit_run(db, run_id)
    checks = [c["ok"] for c in audit["data"]["checks"]] if audit["ok"] is True else []
    stats = co["data"]["stats"]
    print(
        f"Nguyện vọng: {wishes} · chốt {freeze_s:.2f} s · chờ số công cộng {wait_s:.1f} s · "
        f"tính + giữ chỗ {compute_s:.2f} s"
    )
    print(
        f"Giữ {co['data']['heldSeats']} chỗ · lý do không nhận {stats['unassignedByCode']} · "
        f"cắt tìm kiếm {stats['truncated']}"
    )
    print(
        f"Ghi: {apply_s:.1f} s · {len(batches)} lô · lô dài nhất {max(b[0] for b in batches):.1f} s · "
        f"kiểm toán {checks}"
    )
    print(json.dumps({"wishes": wishes, "freeze_s": freeze_s, "wait_s": wait_s, "compute_s": compute_s,
                      "held": co["data"]["heldSeats"], "apply_s": apply_s, "batches": len(batches),
                      "max_batch_s": max(b[0] for b in batches), "audit": checks}))  # fmt: skip


async def prefs_verify(db: AsyncDatabase[Doc]) -> int:
    """Sau load:prefs-allocate: mỗi lớp sĩ số = Enrollment ≤ capacity · không còn chỗ giữ · mỗi Enrollment có
    đúng 1 nhật ký `enrollment.allocate` · mọi người tham gia đã ghi · kiểm toán 6 ✓."""
    failed = 0

    def check(name: str, ok: bool, detail: str) -> None:
        nonlocal failed
        failed += 0 if ok else 1
        print(f"  {'✔' if ok else '✘'} {name} — {detail}")

    period = await _pref_period(db)
    run = await db["allocationruns"].find_one({"periodId": period["_id"]})
    if run is None:
        raise SystemExit("Chưa phân bổ — chạy load:prefs-allocate trước.")
    courses = [c["_id"] for c in await db["courses"].find({"code": {"$regex": "^ZZL2"}}, {"_id": 1}).to_list()]
    sections = await db["classsections"].find({"courseId": {"$in": courses}}).to_list()
    skewed = 0
    enrolled = 0
    for sec in sections:
        n = await db["enrollments"].count_documents({"classSectionId": sec["_id"]})
        enrolled += n
        skewed += not (n == sec["enrolledCount"] <= sec["capacity"])
    check("Từng lớp: sĩ số = Enrollment ≤ sĩ số tối đa", skewed == 0, f"{skewed}/{len(sections)} lớp lệch")
    held = await allocation_service.held_section_ids(db)
    stuck = sum(str(sec["_id"]) in held for sec in sections)
    check("Không còn chỗ giữ sau khi ghi xong", stuck == 0, f"{stuck} lớp còn giữ")
    logs = await db["auditlogs"].count_documents(
        {"action": "enrollment.allocate", "targetId": {"$in": [sec["_id"] for sec in sections]}}
    )
    check("Mỗi Enrollment có đúng 1 nhật ký enrollment.allocate", logs == enrolled, f"{logs} nhật ký / {enrolled}")
    total = await db["allocationresults"].count_documents({"runId": run["_id"]})
    applied = await db["allocationresults"].count_documents({"runId": run["_id"], "apply.status": "applied"})
    check(
        "Mọi người tham gia đã ghi",
        run["status"] == "applied" and applied == total,
        f"{applied}/{total} · {run['status']}",
    )
    audit = await allocation_service.audit_run(db, str(run["_id"]))
    ok6 = audit["ok"] is True and all(c["ok"] for c in audit["data"]["checks"])
    check("Kiểm toán 6 bước", ok6, "✓" if ok6 else str(audit))
    print(f"✘ {failed} kiểm tra không đạt" if failed else "✔ Nguyện vọng: dữ liệu nhất quán sau test tải")
    return 1 if failed else 0


async def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")  # type: ignore[union-attr]
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    db = get_database()
    try:
        if cmd == "prepare":
            await prepare(db)
        elif cmd == "verify":
            return await verify(db)
        elif cmd == "prefs-prepare":
            await prefs_prepare(db)
        elif cmd == "prefs-allocate":
            await prefs_allocate(db)
        elif cmd == "prefs-verify":
            return await prefs_verify(db)
        elif cmd == "cleanup":
            out = await cleanup(db)
            SESSIONS_FILE.unlink(missing_ok=True)
            PREFS_FILE.unlink(missing_ok=True)
            print(f"✔ Đã dọn: {out['students']} SV test tải, {out['enrollments']} lượt đăng ký, tệp phiên")
        else:
            print(__doc__)
            return 2
    finally:
        await close_client()
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
