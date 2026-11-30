"""KỊCH BẢN HỦY LỚP cho buổi bảo vệ + E2E (Gđ 13) — dùng qua `python -m app.scripts.testkit class-cancel-*`.

Hủy lớp chỉ làm được khi MỌI đợt đăng ký đã đóng ≥ 5′ (đợt seed mở tới 31/12) → kịch bản phải ĐÓNG đợt rồi trả lại:
- `class_cancel_close`: đợt của học kỳ hiện tại đang chặn hủy lớp → đóng từ 6 phút trước (đóng + hạn hủy = now − 6′),
  lưu ngày gốc vào `testkitRestore` (đã có thì giữ — chạy lại không đè). Từ chối khi kịch bản nguyện vọng còn chạy
  (2 kịch bản cùng dời 1 đợt — red team RT10) hoặc đợt đang bị đóng bởi tag khác.
- `class_cancel_reopen`: trả ngày gốc của đúng tag. Lớp đã hủy KHÔNG mở lại được (hồ sơ) → `npm run seed`.
- `class_cancel_fixture` (E2E): 5 lớp A–E hợp lệ (tạo qua `save_class_section`, SV đăng ký bằng CHÍNH lõi đăng ký) —
  CN tiết lạ, phòng `E2E-HL*`, học phần chưa có lớp nào trong học kỳ, GV ≠ gv001, SV ngoài K2024 KTPM; ghi bản ghi
  `testkit_fixtures` để dọn đúng dữ liệu của nó.
- `class_cancel_pending` (E2E): lớp E chỉ chạy LỆNH 1 → lớp "đang hủy dở" thật (thẻ bảng điều khiển + "Tiếp tục hủy").
- `class_cancel_undo` (E2E): xóa đúng dữ liệu fixture + trả ngày đợt. Chạy lại an toàn.
CHỐT CHẶN DB (RT1 — `$env:MONGODB_URI` thắng `.env.local`): đóng/mở lại chỉ `dkhp`/`dkhp_pytest` (khác cần `--force`);
fixture/pending/undo chỉ 2 DB đó, KHÔNG có `--force`. Chặn TRƯỚC mọi truy vấn.
"""

from datetime import UTC, datetime, timedelta
from typing import Any

from bson import ObjectId
from pydantic import ValidationError
from pymongo.asynchronous.database import AsyncDatabase

from app.core.db import Doc
from app.schemas.admin import ClassCancelInput, ClassSectionInput
from app.schemas.auth import CurrentUser
from app.scripts.preference_kit import SAFE_DBS, TESTKIT_ACTOR, guard_db
from app.services import class_cancel_service, class_section_service
from app.services.class_cancel_common import period_blocks
from app.services.enrollment_service import join_waitlist, register_class

CLOSE_AGO = timedelta(minutes=6)  # > 5′ biên "đã đóng" của hủy lớp
DEMO_EXCLUDE = ("2451010001", "2451010003", "2451010099")  # tài khoản E2E / demo dùng ở spec khác
KTPM = "7480103"
FIXTURE_KIND = "class-cancel"
# A: đầy + 1 chờ · B: 1 SV (gõ mã) · C + D: CÙNG học phần, mỗi lớp 1 SV < tối thiểu 2 nhưng GỘP đủ 2 (hàng loạt: cảnh
# báo "hủy hết lớp của học phần" + thông báo của D không gợi ý C) · E: dưới tối thiểu (hủy dở)
PLAN: list[dict[str, Any]] = [
    {"key": "A", "course": 0, "suffix": "91", "capacity": 2, "min": 2, "students": 2, "waiting": 1, "start": 14},
    {"key": "B", "course": 1, "suffix": "91", "capacity": 40, "min": 1, "students": 1, "waiting": 0, "start": 11},
    {"key": "C", "course": 2, "suffix": "91", "capacity": 40, "min": 2, "students": 1, "waiting": 0, "start": 8},
    {"key": "D", "course": 2, "suffix": "92", "capacity": 40, "min": 2, "students": 1, "waiting": 0, "start": 5},
    {"key": "E", "course": 3, "suffix": "91", "capacity": 40, "min": 15, "students": 1, "waiting": 0, "start": 2},
]


def guard_strict(name: str) -> None:
    """Fixture / hủy dở / dọn: CHỈ DB máy dev / kiểm thử — không có ngoại lệ `--force`."""
    if name not in SAFE_DBS:
        raise SystemExit(f"Từ chối chạy kịch bản hủy lớp trên DB '{name}' (chỉ {sorted(SAFE_DBS)}, không có --force).")


async def _current_semester(db: AsyncDatabase[Doc]) -> Doc:
    semester = await db["semesters"].find_one({"isCurrent": True})
    if semester is None:
        raise SystemExit("Không có học kỳ hiện tại — chạy `npm run seed` trước.")
    return semester


# ---------------------------------------------------------------- đóng / mở lại đợt


async def class_cancel_close(
    db: AsyncDatabase[Doc], *, tag: str = "demo", force: bool = False, now: datetime | None = None
) -> dict[str, Any]:
    guard_db(db.name, force)
    now = now or datetime.now(UTC)
    if await db["preferenceperiods"].find_one({"createdBy": "testkit"}, {"_id": 1}):
        raise SystemExit(
            "Kịch bản nguyện vọng còn chạy — `npm run demo:nguyen-vong:reset` / `testkit preference-undo` trước."
        )
    other = await db["registrationperiods"].find_one(
        {"testkitRestore": {"$exists": True}, "testkitRestore.tag": {"$ne": tag}}, {"name": 1}
    )
    if other:
        raise SystemExit(f"Đợt «{other['name']}» đang bị kịch bản khác đóng — chạy `class-cancel-reopen` của tag đó.")
    semester = await _current_semester(db)
    close_at = (now - CLOSE_AGO).replace(microsecond=0)
    closed = 0
    for p in await db["registrationperiods"].find({"semesterId": semester["_id"]}).to_list():
        if not period_blocks(p, now):
            continue
        update: Doc = {"closeAt": close_at, "cancelDeadline": close_at}
        if p["openAt"] >= close_at:
            update["openAt"] = close_at - timedelta(days=1)
        if "testkitRestore" not in p:  # chạy lại: KHÔNG đè ngày gốc đã lưu
            update["testkitRestore"] = {
                "tag": tag,
                "openAt": p["openAt"],
                "closeAt": p["closeAt"],
                "cancelDeadline": p.get("cancelDeadline"),
            }
        await db["registrationperiods"].update_one({"_id": p["_id"]}, {"$set": update})
        closed += 1
    out: dict[str, Any] = {"database": db.name, "closed": closed, "closeAt": close_at.isoformat()}
    if db.name == "dkhp":  # gợi ý cho buổi demo: lớp dưới tối thiểu + 1 mã SV mẫu / lớp (đăng nhập xem thông báo)
        out["belowMin"] = await _below_min_samples(db, semester["_id"])
    return out


async def _below_min_samples(db: AsyncDatabase[Doc], semester_id: ObjectId) -> list[dict[str, Any]]:
    flt = {"semesterId": semester_id, "status": "open", "$expr": {"$lt": ["$enrolledCount", "$minToOpen"]}}
    rows: list[dict[str, Any]] = []
    for sec in (
        await db["classsections"].find(flt, {"code": 1, "enrolledCount": 1, "minToOpen": 1}).sort("code", 1).to_list()
    ):
        sample = None
        e = await db["enrollments"].find_one({"classSectionId": sec["_id"]}, {"studentId": 1}, sort=[("_id", 1)])
        if e is not None:
            st = await db["students"].find_one({"_id": e["studentId"]}, {"studentCode": 1})
            sample = st.get("studentCode") if st else None
        rows.append(
            {
                "code": sec["code"],
                "enrolled": sec["enrolledCount"],
                "minToOpen": sec.get("minToOpen"),
                "student": sample,
            }
        )
    return rows


async def class_cancel_reopen(db: AsyncDatabase[Doc], *, tag: str = "demo", force: bool = False) -> dict[str, Any]:
    guard_db(db.name, force)
    reopened = 0
    for p in await db["registrationperiods"].find({"testkitRestore.tag": tag}).to_list():
        r = p["testkitRestore"]
        await db["registrationperiods"].update_one(
            {"_id": p["_id"]},
            {
                "$set": {"openAt": r["openAt"], "closeAt": r["closeAt"], "cancelDeadline": r.get("cancelDeadline")},
                "$unset": {"testkitRestore": ""},
            },
        )
        reopened += 1
    return {
        "database": db.name,
        "reopened": reopened,
        "note": "Lớp đã hủy KHÔNG mở lại được (giữ làm hồ sơ) — muốn dữ liệu demo như ban đầu: npm run seed.",
    }


# ---------------------------------------------------------------- fixture E2E


async def _pick_courses(db: AsyncDatabase[Doc], semester_id: ObjectId) -> list[Doc]:
    used = set(await db["classsections"].distinct("courseId", {"semesterId": semester_id}))
    docs = (
        await db["courses"]
        .find({"isActive": {"$ne": False}, "prerequisites": {"$size": 0}}, {"code": 1, "name": 1, "credits": 1})
        .sort("code", 1)
        .to_list()
    )
    return [c for c in docs if c["_id"] not in used]


async def _pick_lecturer(db: AsyncDatabase[Doc], semester_id: ObjectId) -> Doc:
    """GV ≠ gv001 (E2E/video dùng gv001) và KHÔNG có buổi Chủ nhật nào trong học kỳ (lớp fixture học Chủ nhật)."""
    sunday = set(await db["classsections"].distinct("lecturerId", {"semesterId": semester_id, "schedule.dayOfWeek": 8}))
    for lec in await db["lecturers"].find({"lecturerCode": {"$ne": "gv001"}}).sort("lecturerCode", -1).to_list():
        if lec["_id"] not in sunday and lec.get("userId"):
            return lec
    raise SystemExit("Không tìm được giảng viên rảnh Chủ nhật cho kịch bản hủy lớp.")


async def _students(db: AsyncDatabase[Doc]) -> list[Doc]:
    ktpm = await db["majors"].find_one({"code": KTPM}, {"_id": 1})
    flt: Doc = {"status": "dang-hoc", "studentCode": {"$nin": list(DEMO_EXCLUDE), "$not": {"$regex": "^99"}}}
    if ktpm:
        flt["$nor"] = [{"cohort": 2024, "majorId": ktpm["_id"]}]
    return (
        await db["students"].find(flt, {"userId": 1, "studentCode": 1, "fullName": 1}).sort("studentCode", -1).to_list()
    )


def _actor(st: Doc) -> CurrentUser:
    return {"id": str(st["userId"]), "name": st.get("fullName", ""), "username": st["studentCode"], "role": "student"}


async def class_cancel_fixture(
    db: AsyncDatabase[Doc], *, tag: str = "e2e", force: bool = False, now: datetime | None = None
) -> dict[str, Any]:
    guard_strict(db.name)
    del force  # không có ngoại lệ
    now = now or datetime.now(UTC)
    if await db["testkit_fixtures"].find_one({"kind": FIXTURE_KIND, "tag": tag}, {"_id": 1}):
        raise SystemExit(f"Còn fixture hủy lớp tag «{tag}» — chạy `testkit class-cancel-undo --tag {tag}` trước.")
    semester = await _current_semester(db)
    lecturer = await _pick_lecturer(db, semester["_id"])
    candidates = await _pick_courses(db, semester["_id"])
    pool = await _students(db)
    started = datetime.now(UTC) - timedelta(seconds=1)
    record: Doc = {
        "kind": FIXTURE_KIND,
        "tag": tag,
        "classIds": [],
        "studentUserIds": [],
        "lecturerUserId": lecturer["userId"],
        "startedAt": started,
    }
    await db["testkit_fixtures"].insert_one(record)  # ghi TRƯỚC: lỗi giữa chừng thì undo vẫn dọn được phần đã tạo
    courses: list[Doc] = []
    out: dict[str, Any] = {"database": db.name, "lecturer": lecturer["lecturerCode"], "classes": {}}
    for item in PLAN:
        while len(courses) <= item["course"]:
            courses.append(await _next_course(db, semester, candidates, lecturer, item))
        course = courses[item["course"]]
        sec = await _create(db, semester, course, lecturer, item, now)
        await db["testkit_fixtures"].update_one({"_id": record["_id"]}, {"$push": {"classIds": sec["_id"]}})
        enrolled, waiting = [], []
        for want, bucket, op in (
            (item["students"], enrolled, register_class),
            (item["waiting"], waiting, join_waitlist),
        ):
            while len(bucket) < want:
                if not pool:
                    raise SystemExit(f"Hết sinh viên phù hợp để dựng lớp {sec['code']}.")
                st = pool.pop(0)
                res = await op(db, _actor(st), str(sec["_id"]), now)
                if res["ok"] is True:
                    bucket.append(st["studentCode"])
                    await db["testkit_fixtures"].update_one(
                        {"_id": record["_id"]}, {"$push": {"studentUserIds": st["userId"]}}
                    )
        out["classes"][item["key"]] = {
            "id": str(sec["_id"]),
            "code": sec["code"],
            "course": course["code"],
            "students": enrolled,
            "waiting": waiting,
        }
    return out


async def _next_course(
    db: AsyncDatabase[Doc], semester: Doc, candidates: list[Doc], lecturer: Doc, item: dict[str, Any]
) -> Doc:
    """Học phần kế tiếp dùng được: tạo THỬ được lớp hợp lệ (mã đúng mẫu) — không dùng được thì bỏ qua."""
    while candidates:
        course = candidates.pop(0)
        try:
            _form(semester, course, lecturer, item)
        except ValidationError:
            continue
        return course
    raise SystemExit("Hết học phần chưa có lớp trong học kỳ để dựng kịch bản hủy lớp.")


def _form(semester: Doc, course: Doc, lecturer: Doc, item: dict[str, Any]) -> ClassSectionInput:
    return ClassSectionInput.model_validate(
        {
            "semesterId": str(semester["_id"]),
            "courseId": str(course["_id"]),
            "code": f"{course['code']}-{item['suffix']}",
            "lecturerId": str(lecturer["_id"]),
            "capacity": item["capacity"],
            "minToOpen": item["min"],
            "schedule": [
                {
                    "dayOfWeek": 8,
                    "startPeriod": item["start"],
                    "endPeriod": item["start"] + 2,
                    "weeks": list(range(1, 16)),
                    "room": f"E2E-HL{item['key']}",
                }
            ],
        }
    )


async def _create(
    db: AsyncDatabase[Doc], semester: Doc, course: Doc, lecturer: Doc, item: dict[str, Any], now: datetime
) -> Doc:
    res = await class_section_service.save_class_section(
        db, None, _form(semester, course, lecturer, item), TESTKIT_ACTOR, now
    )
    if res["ok"] is not True:
        raise SystemExit(f"Không tạo được lớp kịch bản {item['key']}: {res['error']}")
    oid = ObjectId(res["data"]["id"])
    await db["classsections"].update_one({"_id": oid}, {"$set": {"testkitTag": item["key"]}})
    sec = await db["classsections"].find_one({"_id": oid})
    assert sec is not None
    return sec


async def _record(db: AsyncDatabase[Doc], tag: str) -> Doc:
    record = await db["testkit_fixtures"].find_one({"kind": FIXTURE_KIND, "tag": tag})
    if record is None:
        raise SystemExit(f"Chưa có fixture hủy lớp tag «{tag}» — chạy `testkit class-cancel-fixture --tag {tag}`.")
    return record


async def class_cancel_pending(
    db: AsyncDatabase[Doc], *, tag: str = "e2e", force: bool = False, now: datetime | None = None
) -> dict[str, Any]:
    """Lớp E chỉ đổi trạng thái (LỆNH 1, lý do "dưới tối thiểu") — chưa dọn → "đang hủy dở" thật."""
    guard_strict(db.name)
    del force
    now = now or datetime.now(UTC)
    record = await _record(db, tag)
    sec = await db["classsections"].find_one({"_id": {"$in": record["classIds"]}, "testkitTag": "E"})
    if sec is None:
        raise SystemExit("Fixture thiếu lớp E.")
    data = ClassCancelInput(reason="below_min", note="", confirmCode=sec["code"], expectedEnrolled=sec["enrolledCount"])
    res = await class_cancel_service.cancel_class_section(db, str(sec["_id"]), data, TESTKIT_ACTOR, now)
    if res["ok"] is not True:
        raise SystemExit(f"Không hủy được lớp E: {res['error']}")
    return {"database": db.name, "code": sec["code"], "enrolled": sec["enrolledCount"]}


async def class_cancel_undo(db: AsyncDatabase[Doc], *, tag: str = "e2e", force: bool = False) -> dict[str, Any]:
    guard_strict(db.name)
    del force
    out = {"classes": 0, "enrollments": 0, "waiting": 0, "notifications": 0, "auditlogs": 0, "reopened": 0}
    for record in await db["testkit_fixtures"].find({"kind": FIXTURE_KIND, "tag": tag}).to_list():
        ids: list[ObjectId] = list(record.get("classIds") or [])
        users: list[Any] = [*record.get("studentUserIds", []), record.get("lecturerUserId")]
        out["enrollments"] += (await db["enrollments"].delete_many({"classSectionId": {"$in": ids}})).deleted_count
        out["waiting"] += (await db["waitlistentries"].delete_many({"classSectionId": {"$in": ids}})).deleted_count
        out["notifications"] += (
            await db["notifications"].delete_many(
                {"userId": {"$in": [u for u in users if u]}, "createdAt": {"$gte": record["startedAt"]}}
            )
        ).deleted_count
        out["auditlogs"] += (await db["auditlogs"].delete_many({"targetId": {"$in": ids}})).deleted_count
        out["classes"] += (await db["classsections"].delete_many({"_id": {"$in": ids}})).deleted_count
        await db["testkit_fixtures"].delete_one({"_id": record["_id"]})
    out["reopened"] = (await class_cancel_reopen(db, tag=tag))["reopened"]
    return out
