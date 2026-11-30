"""T6.05 gói B — lớp học phần: mở/sửa/xóa lớp, sĩ số, đồng bộ sĩ số, đôn hàng chờ khi tăng sĩ số.

Port `scripts/check-admin.ts` (B) + `scripts/check-seat-admin.ts` (E4, F7 — nay CẢ 2 phía đều là Python) + ca mới:
phòng nhập chữ thường vẫn bị bắt trùng (lỗi có từ bản TS), đồng bộ sĩ số thu hồi chỗ rò → đôn người chờ.
"""

import itertools
from collections.abc import Iterator
from datetime import timedelta
from typing import Any

import pytest
from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase

from app.api.deps import get_now
from app.core.db import Doc
from app.main import app
from app.services import class_section_service, enrollment_service
from tests.admin.conftest import Api
from tests.enrollment.conftest import World, world  # noqa: F401  # fixture `world` dùng chung với lõi đăng ký

WEEKS = list(range(1, 16))
_years = itertools.count(2000)  # năm học riêng cho mỗi lần dùng fixture `catalog`


@pytest.fixture
async def catalog(admin: Api, db_test: AsyncDatabase[Doc]) -> dict[str, Any]:
    """1 học kỳ (qua API) + 2 học phần + 2 giảng viên — riêng cho mỗi test."""
    n = ObjectId()
    year = next(_years)  # năm học riêng mỗi test → không trùng mã học kỳ
    sem = await admin.call("POST", "/admin/semesters", {
        "academicYear": f"{year}-{year + 1}", "term": 1, "name": "", "startDate": f"{year}-09-01",
        "endDate": f"{year + 1}-01-20", "minCredits": 0, "maxCredits": 30, "isCurrent": False,
    })  # fmt: skip
    assert sem["ok"], sem
    tag = f"{int(str(n)[-6:], 16) % 10000:04d}"  # chữ số: mã học phần phải là [A-Z]{2,4}[0-9]{3,5}
    c1, c2 = (await db_test["courses"].insert_many([
        {"code": f"ZZB{tag}1", "name": "Kiểm thử lớp 1", "credits": 3, "prerequisites": [], "isActive": True},
        {"code": f"ZZB{tag}2", "name": "Kiểm thử lớp 2", "credits": 3, "prerequisites": [], "isActive": True},
    ])).inserted_ids  # fmt: skip
    l1, l2 = (await db_test["lecturers"].insert_many([
        {"userId": ObjectId(), "lecturerCode": f"zzb{tag}1", "fullName": "Giảng Viên Một", "facultyId": ObjectId()},
        {"userId": ObjectId(), "lecturerCode": f"zzb{tag}2", "fullName": "Giảng Viên Hai", "facultyId": ObjectId()},
    ])).inserted_ids  # fmt: skip
    return {"sem": sem["data"]["id"], "c1": str(c1), "c2": str(c2), "l1": str(l1), "l2": str(l2),
            "code1": f"ZZB{tag}1", "code2": f"ZZB{tag}2"}  # fmt: skip


def section_body(cat: dict[str, Any], **over: Any) -> dict[str, Any]:
    body = {
        "semesterId": cat["sem"],
        "courseId": cat["c1"],
        "code": f"{cat['code1'].lower()}-01",  # mã tự viết hoa
        "lecturerId": cat["l1"],
        "capacity": 40,
        "minToOpen": 0,
        "schedule": [{"dayOfWeek": 2, "startPeriod": 1, "endPeriod": 3, "weeks": WEEKS, "room": "z.999"}],
    }
    return {**body, **over}


def slot(day: int, start: int, end: int, room: str = "", weeks: list[int] | None = None) -> dict[str, Any]:
    return {"dayOfWeek": day, "startPeriod": start, "endPeriod": end, "weeks": weeks or WEEKS, "room": room}


async def test_create_and_resource_conflicts(admin: Api, db_test: AsyncDatabase[Doc], catalog: dict[str, Any]) -> None:
    cat = catalog
    s1 = await admin.call("POST", "/admin/class-sections", section_body(cat))
    assert s1["ok"], s1
    doc = await db_test["classsections"].find_one({"_id": ObjectId(s1["data"]["id"])})
    assert doc is not None
    assert doc["code"] == f"{cat['code1']}-01" and doc["schedule"][0]["room"] == "Z.999"  # phòng tự viết hoa
    assert doc["enrolledCount"] == 0 and doc["status"] == "open" and doc["createdAt"] == doc["updatedAt"]

    other = {"courseId": cat["c2"], "code": f"{cat['code2']}-01"}
    bad_code = await admin.call("POST", "/admin/class-sections", section_body(cat, code=f"{cat['code2']}-01"))
    assert bad_code == {
        "ok": False,
        "error": f"Mã lớp phải bắt đầu bằng mã học phần, ví dụ {cat['code1']}-01.",
        "code": "VALIDATION",
    }
    lec = await admin.call(
        "POST", "/admin/class-sections", section_body(cat, **other, schedule=[slot(2, 3, 5, "Z.998")])
    )
    assert lec["code"] == "RESOURCE_CONFLICT"
    assert lec["error"] == f"Giảng viên đã dạy lớp {cat['code1']}-01 vào Thứ 2, tiết 3."
    room = await admin.call(
        "POST",
        "/admin/class-sections",
        section_body(cat, **other, lecturerId=cat["l2"], schedule=[slot(2, 2, 4, "Z.999")]),
    )
    assert room["code"] == "RESOURCE_CONFLICT"
    assert room["error"] == f"Phòng Z.999 đã có lớp {cat['code1']}-01 vào Thứ 2, tiết 2–3."
    # Lỗi có từ bản TS: truy vấn bằng tên phòng CHƯA viết hoa → nhập "z.999" không thấy lớp ở "Z.999"
    lower_room = await admin.call(
        "POST",
        "/admin/class-sections",
        section_body(cat, **other, lecturerId=cat["l2"], schedule=[slot(2, 2, 4, "z.999")]),
    )
    assert lower_room["code"] == "RESOURCE_CONFLICT", lower_room
    no_lecturer = await admin.call(
        "POST", "/admin/class-sections", section_body(cat, **other, lecturerId=None, schedule=[slot(2, 1, 1, "Z.999")])
    )
    assert no_lecturer["code"] == "RESOURCE_CONFLICT"  # trùng phòng vẫn bắt khi lớp chưa phân công GV
    alt_weeks = await admin.call(
        "POST",
        "/admin/class-sections",
        section_body(cat, **other, lecturerId=cat["l2"], schedule=[slot(2, 1, 3, "Z.999", list(range(16, 21)))]),
    )
    assert alt_weeks["ok"], alt_weeks  # cùng phòng, cùng giờ nhưng KHÁC tuần → hợp lệ

    dup = await admin.call("POST", "/admin/class-sections", section_body(cat, schedule=[slot(6, 1, 3)]))
    assert dup == {"ok": False, "error": f"Mã lớp {cat['code1']}-01 đã tồn tại trong học kỳ này.", "code": "DUPLICATE"}

    ghost = str(ObjectId())
    for field, message in (
        ("semesterId", "Học kỳ không tồn tại."),
        ("courseId", "Học phần không tồn tại."),
        ("lecturerId", "Giảng viên không tồn tại."),
    ):
        res = await admin.call("POST", "/admin/class-sections", section_body(cat, **{field: ghost}))
        assert res == {"ok": False, "error": message, "code": "INVALID_REFERENCE"}


async def test_section_validation(admin: Api, catalog: dict[str, Any]) -> None:
    for bad in (
        section_body(catalog, schedule=[slot(2, 1, 3), slot(2, 3, 4)]),  # 2 buổi của CÙNG lớp trùng nhau
        section_body(catalog, minToOpen=50),  # tối thiểu > tối đa
        section_body(catalog, schedule=[slot(2, 4, 3)]),  # tiết bắt đầu > kết thúc
        section_body(catalog, schedule=[slot(2, 1, 17)]),  # quá 16 tiết/ngày
        section_body(catalog, schedule=[slot(9, 1, 3)]),  # thứ 9
        section_body(catalog, schedule=[slot(2, 1, 3, weeks=[0, 1])]),  # tuần 0
        section_body(catalog, schedule=[]),
        section_body(catalog, capacity=0),
        section_body(catalog, code="ZZB-01"),
    ):
        res = await admin.raw("POST", "/admin/class-sections", bad)
        assert res.status_code == 422, bad


async def test_capacity_and_delete_rules(admin: Api, db_test: AsyncDatabase[Doc], catalog: dict[str, Any]) -> None:
    cat = catalog
    s1 = (await admin.call("POST", "/admin/class-sections", section_body(cat)))["data"]["id"]
    sid = ObjectId(s1)
    await db_test["classsections"].update_one({"_id": sid}, {"$set": {"enrolledCount": 5}})  # giả lập 5 SV

    lower = await admin.call("PUT", f"/admin/class-sections/{s1}", section_body(cat, capacity=3))
    assert lower == {
        "ok": False,
        "error": "Sĩ số tối đa không được nhỏ hơn số sinh viên đã đăng ký (5).",
        "code": "CAPACITY_TOO_LOW",
    }
    unchanged = await db_test["classsections"].find_one({"_id": sid})
    assert unchanged is not None and unchanged["capacity"] == 40  # dữ liệu không đổi

    equal = await admin.call("PUT", f"/admin/class-sections/{s1}", section_body(cat, capacity=5))
    assert equal["ok"]
    after = await db_test["classsections"].find_one({"_id": sid})
    assert (
        after is not None and after["enrolledCount"] == 5 and after["capacity"] == 5
    )  # KHÔNG ghi enrolledCount từ form
    log = await db_test["auditlogs"].find_one({"targetId": sid, "action": "admin.update"})
    assert log is not None and log["metadata"] == {
        "code": f"{cat['code1']}-01",
        "capacityBefore": 40,
        "capacityAfter": 5,
    }

    move = await admin.call(
        "PUT", f"/admin/class-sections/{s1}", section_body(cat, courseId=cat["c2"], code=f"{cat['code2']}-09")
    )
    assert move == {
        "ok": False,
        "error": "Lớp đã có sinh viên đăng ký — không thể đổi học kỳ hoặc học phần.",
        "code": "IN_USE",
    }
    busy = await admin.call("DELETE", f"/admin/class-sections/{s1}")  # còn giữ 5 chỗ (dù chưa có Enrollment)
    assert busy == {"ok": False, "error": "Lớp không tồn tại hoặc vừa có sinh viên đăng ký.", "code": "NOT_FOUND"}
    sem_busy = await admin.call("DELETE", f"/admin/semesters/{cat['sem']}")
    assert sem_busy["code"] == "IN_USE"

    await db_test["enrollments"].insert_one({"classSectionId": sid, "studentId": ObjectId(), "semesterId": ObjectId()})
    with_students = await admin.call("DELETE", f"/admin/class-sections/{s1}")
    assert with_students["error"] == "Không thể xóa: lớp đã có sinh viên đăng ký."
    await db_test["enrollments"].delete_many({"classSectionId": sid})
    await db_test["classsections"].update_one({"_id": sid}, {"$set": {"enrolledCount": 0}})
    assert (await admin.call("DELETE", f"/admin/class-sections/{s1}"))["ok"]
    assert await db_test["classsections"].find_one({"_id": sid}) is None
    assert await db_test["auditlogs"].find_one({"targetId": sid, "action": "admin.delete"}) is not None
    assert (await admin.call("PUT", f"/admin/class-sections/{s1}", section_body(cat)))["code"] == "NOT_FOUND"


# ---------------------------------------------------------------- đồng bộ sĩ số + đôn hàng chờ (E4, F7)


@pytest.fixture
def clock() -> Iterator[list[Any]]:
    """Ghi đè giờ của API: `clock[0] = datetime` (None = giờ thật)."""
    holder: list[Any] = [None]
    real = get_now

    app.dependency_overrides[get_now] = lambda: holder[0] or real()
    yield holder
    app.dependency_overrides.pop(get_now, None)


def put_body(w: World, section: Doc, capacity: int) -> dict[str, Any]:
    return {
        "semesterId": str(w.semester_id),
        "courseId": str(section["courseId"]),
        "code": section["code"],
        "lecturerId": None,
        "capacity": capacity,
        "minToOpen": 0,
        "schedule": [{k: v for k, v in s.items()} for s in section["schedule"]],
    }


async def test_reconcile_only_quiet_sections(admin: Api, world: World, clock: list[Any]) -> None:  # noqa: F811
    db = world.db
    course = await world.course(credits=2)
    s = await world.section(course, 3, 13, 15, capacity=40)
    # Rò 1 chỗ (sĩ số 1, chưa ai đăng ký) + lớp "yên" từ 10 phút trước
    await db["classsections"].update_one(
        {"_id": s["_id"]}, {"$set": {"enrolledCount": 1, "updatedAt": world.now - timedelta(minutes=10)}}
    )
    a = await world.student()
    r = await enrollment_service.register_class(db, a.actor, str(s["_id"]), world.now)
    assert r["ok"] and await world.count(s) == 2  # Enrollment 1, còn rò 1

    sem = str(world.semester_id)
    busy = await admin.call("POST", f"/admin/semesters/{sem}/reconcile-seats")
    assert busy["ok"] and busy["data"]["skippedBusy"] >= 1 and await world.count(s) == 2  # vừa có người giữ chỗ

    clock[0] = world.now + timedelta(minutes=6)
    fixed = await admin.call("POST", f"/admin/semesters/{sem}/reconcile-seats")
    assert {"code": s["code"], "before": 2, "after": 1} in fixed["data"]["fixed"]
    assert await world.count(s) == 1
    log = await db["auditlogs"].find_one({"action": "admin.reconcile", "targetId": world.semester_id})
    assert log is not None and log["actorId"] == admin.oid
    again = await admin.call("POST", f"/admin/semesters/{sem}/reconcile-seats")
    assert all(f["code"] != s["code"] for f in again["data"]["fixed"])

    # THIẾU chỗ (không xảy ra theo thiết kế) → nâng NGAY dù lớp chưa yên (chiều an toàn)
    await db["classsections"].update_one({"_id": s["_id"]}, {"$set": {"enrolledCount": 0, "updatedAt": world.now}})
    clock[0] = None
    raised = await admin.call("POST", f"/admin/semesters/{sem}/reconcile-seats")
    assert {"code": s["code"], "before": 0, "after": 1} in raised["data"]["fixed"]

    cancel = await enrollment_service.cancel_enrollment(db, a.actor, str(s["_id"]), world.now)
    assert cancel["ok"] and await world.count(s) == 0 and not await world.enrolled_in(a, s)
    assert (await admin.call("POST", "/admin/semesters/khong-phai-id/reconcile-seats"))["code"] == "NOT_FOUND"


async def test_capacity_increase_promotes_waitlist(admin: Api, world: World) -> None:  # noqa: F811
    db = world.db
    course = await world.course(credits=2)
    g = await world.section(course, 4, 13, 15, capacity=1)
    sv = await world.students(4)
    assert (await enrollment_service.register_class(db, sv[0].actor, str(g["_id"]), world.now))["ok"]
    for s in sv[1:]:  # tuần tự → thứ tự hàng chờ xác định
        joined = await enrollment_service.join_waitlist(db, s.actor, str(g["_id"]), world.now)
        assert joined["ok"], joined

    grown = await admin.call("PUT", f"/admin/class-sections/{g['_id']}", put_body(world, g, 3))
    assert grown["ok"], grown
    assert await world.enrolled_in(sv[1], g) and await world.enrolled_in(sv[2], g)  # 2 người đầu hàng được đôn
    assert not await world.enrolled_in(sv[3], g) and await world.position(sv[3], g) == 1
    real = await db["enrollments"].count_documents({"classSectionId": g["_id"]})
    assert real == 3 and await world.count(g) == 3  # bất biến count(Enrollment) = enrolledCount ≤ capacity
    promoted = await db["auditlogs"].count_documents({"action": "enrollment.promote", "targetId": g["_id"]})
    assert promoted == 2

    shrink = await admin.call("PUT", f"/admin/class-sections/{g['_id']}", put_body(world, g, 2))
    assert shrink["code"] == "CAPACITY_TOO_LOW" and await world.count(g) == 3


async def test_reconcile_reclaimed_seat_goes_to_waitlist(admin: Api, world: World, clock: list[Any]) -> None:  # noqa: F811
    db = world.db
    course = await world.course(credits=2)
    s = await world.section(course, 5, 13, 15, capacity=2)
    first, waiting = await world.students(2)
    assert (await enrollment_service.register_class(db, first.actor, str(s["_id"]), world.now))["ok"]
    # Rò 1 chỗ → lớp "đầy" (2/2) dù chỉ 1 Enrollment → SV khác vào hàng chờ
    await db["classsections"].update_one({"_id": s["_id"]}, {"$set": {"enrolledCount": 2}})
    assert (await enrollment_service.join_waitlist(db, waiting.actor, str(s["_id"]), world.now))["ok"]
    await db["classsections"].update_one({"_id": s["_id"]}, {"$set": {"updatedAt": world.now - timedelta(minutes=10)}})

    clock[0] = world.now + timedelta(minutes=1)
    res = await admin.call("POST", f"/admin/semesters/{world.semester_id}/reconcile-seats")
    assert {"code": s["code"], "before": 2, "after": 1} in res["data"]["fixed"]
    assert await world.enrolled_in(waiting, s) and await world.count(s) == 2  # chỗ thu hồi → người chờ (không ai chen)


async def test_reconcile_cas_includes_updated_at(
    admin: Api,
    world: World,  # noqa: F811
    clock: list[Any],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Review T6.05: lớp bị chạm (hủy đăng ký "đánh dấu bận") GIỮA lúc đồng bộ đọc lớp và lúc ghi → compare-and-set
    (so cả `updatedAt`) không khớp → bỏ qua, sĩ số giữ nguyên. Bản chỉ so `enrolledCount` sẽ hạ sĩ số oan."""
    db = world.db
    course = await world.course(credits=2)
    s = await world.section(course, 7, 13, 15, capacity=5)
    await db["classsections"].update_one(
        {"_id": s["_id"]}, {"$set": {"enrolledCount": 1, "updatedAt": world.now - timedelta(minutes=10)}}
    )
    real = class_section_service._aggregate  # pyright: ignore[reportPrivateUsage]

    async def touch_then_count(d: Any, pipeline: list[Doc]) -> list[Doc]:
        # Hủy đăng ký chạy xen: chạm `updatedAt` (không đổi enrolledCount) ngay sau khi đồng bộ đã đọc lớp
        await d["classsections"].update_one({"_id": s["_id"]}, {"$currentDate": {"updatedAt": True}})
        return await real(d, pipeline)

    monkeypatch.setattr(class_section_service, "_aggregate", touch_then_count)
    clock[0] = world.now + timedelta(minutes=1)
    res = await admin.call("POST", f"/admin/semesters/{world.semester_id}/reconcile-seats")
    assert all(f["code"] != s["code"] for f in res["data"]["fixed"]) and res["data"]["skippedBusy"] >= 1
    assert await world.count(s) == 1


async def test_cancel_marks_section_busy_before_transaction(world: World, monkeypatch: pytest.MonkeyPatch) -> None:  # noqa: F811
    """Review T6.05: hủy đăng ký chạm `updatedAt` của lớp TRƯỚC transaction xóa Enrollment → trong lúc chờ trả/chuyển
    chỗ, lớp không bao giờ trông "yên" với "Đồng bộ sĩ số"."""
    db = world.db
    course = await world.course(credits=2)
    s = await world.section(course, 8, 13, 15)
    sv = await world.student()
    assert (await enrollment_service.register_class(db, sv.actor, str(s["_id"]), world.now))["ok"]
    old = world.now - timedelta(minutes=10)
    await db["classsections"].update_one({"_id": s["_id"]}, {"$set": {"updatedAt": old}})
    seen: list[Any] = []
    real_tx = enrollment_service.with_transaction

    async def spy(fn: Any) -> Any:
        doc = await db["classsections"].find_one({"_id": s["_id"]}, {"updatedAt": 1})
        seen.append(doc["updatedAt"] if doc else None)
        return await real_tx(fn)

    monkeypatch.setattr(enrollment_service, "with_transaction", spy)
    assert (await enrollment_service.cancel_enrollment(db, sv.actor, str(s["_id"]), world.now))["ok"]
    assert seen and seen[0] is not None and seen[0] > old + timedelta(minutes=5)


async def test_delete_section_clears_waitlist(admin: Api, world: World) -> None:  # noqa: F811
    db = world.db
    course = await world.course(credits=2)
    s = await world.section(course, 2, 14, 16, capacity=1)
    first, waiting = await world.students(2)
    assert (await enrollment_service.register_class(db, first.actor, str(s["_id"]), world.now))["ok"]
    assert (await enrollment_service.join_waitlist(db, waiting.actor, str(s["_id"]), world.now))["ok"]
    # Lớp không còn ai học (đã dọn) nhưng còn người chờ → xóa lớp phải dọn luôn hàng chờ
    await db["enrollments"].delete_many({"classSectionId": s["_id"]})
    await db["classsections"].update_one({"_id": s["_id"]}, {"$set": {"enrolledCount": 0}})
    assert (await admin.call("DELETE", f"/admin/class-sections/{s['_id']}"))["ok"]
    assert await db["waitlistentries"].count_documents({"classSectionId": s["_id"]}) == 0
