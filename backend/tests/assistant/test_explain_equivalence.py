"""`explain_registration` ≡ phần KIỂM TRA của `register_class` (red team #13): cùng `(mã, câu)` trên 13 kịch bản vi phạm
+ kịch bản hợp lệ. Mỗi ca: dựng SV/lớp RIÊNG trên `World`, gọi `explain` TRƯỚC rồi `register_class` (lõi thật) để so.

Lõi đổi mà `explain` không đổi theo → đỏ ngay (bảo vệ việc import hàm `_` riêng của `enrollment_service`).
"""

from datetime import datetime
from typing import Any

from bson import ObjectId

from app.assistant.explain import explain_for_student
from app.services import enrollment_service as svc
from tests.support.world import HOUR, Student, World


async def both(w: World, sv: Student, section: dict[str, Any], now: datetime | None = None) -> tuple[Any, Any]:
    at = now or w.now
    ex = await explain_for_student(w.db, sv.actor, section["code"], at)
    reg = await svc.register_class(w.db, sv.actor, str(section["_id"]), at)
    return ex, reg


def same(ex: dict[str, Any], reg: dict[str, Any], code: str | None) -> None:
    assert ex["found"] is True
    if code is None:
        assert reg["ok"] is True, reg
        assert ex["ok"] is True and ex["violations"] == []
        return
    assert reg["ok"] is False and reg["code"] == code, reg
    assert ex["ok"] is False
    assert (ex["violations"][0]["code"], ex["violations"][0]["message"]) == (reg["code"], reg["error"])


async def counts(w: World) -> tuple[int, int]:
    return await w.db["enrollments"].count_documents({}), await w.db["waitlistentries"].count_documents({})


async def test_valid_registration(world: World) -> None:
    sv = await world.student()
    s = await world.section(await world.course(3), 2, 1, 3)
    same(*await both(world, sv, s), None)


async def test_outside_period(world: World) -> None:
    sv = await world.student()
    s = await world.section(await world.course(3), 2, 1, 3)
    same(*await both(world, sv, s, world.now + 3 * HOUR), "PERIOD_CLOSED")
    sv2 = await world.student()
    same(*await both(world, sv2, s, world.now - 2 * HOUR), "PERIOD_NOT_OPEN")


async def test_wrong_cohort(world: World) -> None:
    sv = await world.student(cohort=2022)
    s = await world.section(await world.course(3), 2, 1, 3)
    same(*await both(world, sv, s), "NOT_ELIGIBLE")


async def test_wrong_major(world: World) -> None:
    sv = await world.student()
    s = await world.section(await world.course(3), 2, 1, 3)
    flt = {"semesterId": world.semester_id}
    await world.db["registrationperiods"].update_one(flt, {"$set": {"targetMajorIds": [ObjectId()]}})
    try:
        same(*await both(world, sv, s), "NOT_ELIGIBLE")
    finally:
        await world.db["registrationperiods"].update_one(flt, {"$set": {"targetMajorIds": []}})


async def test_student_not_active(world: World) -> None:
    sv = await world.student()
    await world.db["students"].update_one({"_id": sv.student_id}, {"$set": {"status": "bao-luu"}})
    s = await world.section(await world.course(3), 2, 1, 3)
    same(*await both(world, sv, s), "NOT_ELIGIBLE")


async def test_missing_prerequisite(world: World) -> None:
    sv = await world.student()
    base = await world.course(3)
    s = await world.section(await world.course(3, [{"courseId": base["_id"], "minScore": 5}]), 2, 1, 3)
    same(*await both(world, sv, s), "PREREQUISITE_NOT_MET")


async def test_schedule_conflict(world: World) -> None:
    sv = await world.student()
    a = await world.section(await world.course(3), 3, 1, 3)
    assert (await svc.register_class(world.db, sv.actor, str(a["_id"]), world.now))["ok"]
    b = await world.section(await world.course(3), 3, 2, 4)
    same(*await both(world, sv, b), "SCHEDULE_CONFLICT")


async def test_credit_limit(world: World) -> None:
    sv = await world.student()
    for day in (2, 3, 4):
        s = await world.section(await world.course(3), day, 7, 9)
        assert (await svc.register_class(world.db, sv.actor, str(s["_id"]), world.now))["ok"]
    extra = await world.section(await world.course(3), 5, 7, 9)
    same(*await both(world, sv, extra), "CREDIT_LIMIT_EXCEEDED")


async def test_duplicate_course(world: World) -> None:
    sv = await world.student()
    c = await world.course(3)
    a = await world.section(c, 2, 10, 12)
    assert (await svc.register_class(world.db, sv.actor, str(a["_id"]), world.now))["ok"]
    a2 = await world.section(c, 4, 10, 12)
    same(*await both(world, sv, a2), "DUPLICATE_COURSE")


async def test_already_enrolled(world: World) -> None:
    sv = await world.student()
    a = await world.section(await world.course(3), 2, 13, 14)
    assert (await svc.register_class(world.db, sv.actor, str(a["_id"]), world.now))["ok"]
    same(*await both(world, sv, a), "ALREADY_ENROLLED")


async def test_full_without_queue(world: World) -> None:
    first, sv = await world.students(2)
    s = await world.section(await world.course(3), 6, 1, 3, capacity=1)
    assert (await svc.register_class(world.db, first.actor, str(s["_id"]), world.now))["ok"]
    ex, reg = await both(world, sv, s)
    same(ex, reg, "CLASS_FULL")
    assert ex["violations"][0]["message"] != svc.WAITLIST_FULL_MESSAGE
    assert ex["waitlist"] == {"hasQueue": False}


async def test_full_with_queue(world: World) -> None:
    first, waiting, sv = await world.students(3)
    s = await world.section(await world.course(3), 6, 4, 6, capacity=1)
    assert (await svc.register_class(world.db, first.actor, str(s["_id"]), world.now))["ok"]
    assert (await svc.join_waitlist(world.db, waiting.actor, str(s["_id"]), world.now))["ok"]
    ex, reg = await both(world, sv, s)
    same(ex, reg, "CLASS_FULL")
    assert reg["error"] == svc.WAITLIST_FULL_MESSAGE
    assert ex["waitlist"]["hasQueue"] is True
    mine = await explain_for_student(world.db, waiting.actor, s["code"], world.now)
    assert mine["waitlist"] == {"hasQueue": True, "myPosition": 1}


async def test_not_full_but_queue_fairness_branch_writes_nothing(world: World) -> None:
    first, waiting, sv = await world.students(3)
    c = await world.course(3)
    s = await world.section(c, 7, 1, 3, capacity=2)
    assert (await svc.register_class(world.db, first.actor, str(s["_id"]), world.now))["ok"]
    # Hàng chờ còn người dù lớp có chỗ trống "kẹt" (vd. PĐT vừa tăng sĩ số) — nhánh công bằng của register_class
    await world.db["waitlistentries"].insert_one(
        {
            "studentId": waiting.student_id,
            "userId": waiting.user_id,
            "classSectionId": s["_id"],
            "semesterId": world.semester_id,
            "courseId": c["_id"],
            "createdAt": world.now,
        }
    )
    before = await counts(world)
    ex = await explain_for_student(world.db, sv.actor, s["code"], world.now)
    assert await counts(world) == before  # explain KHÔNG đôn chỗ (register_class thì có: fill_from_waitlist)
    reg = await svc.register_class(world.db, sv.actor, str(s["_id"]), world.now)
    same(ex, reg, "CLASS_FULL")
    assert reg["error"] == svc.WAITLIST_FULL_MESSAGE


async def test_cancelled_section(world: World) -> None:
    sv = await world.student()
    s = await world.section(await world.course(3), 5, 13, 14)
    await world.db["classsections"].update_one({"_id": s["_id"]}, {"$set": {"status": "cancelled"}})
    same(*await both(world, sv, s), "CLASS_NOT_AVAILABLE")


async def test_all_violations_listed_first_is_register_result(world: World) -> None:
    sv = await world.student()
    base = await world.course(3)
    a = await world.section(await world.course(3), 2, 7, 9)
    assert (await svc.register_class(world.db, sv.actor, str(a["_id"]), world.now))["ok"]
    b = await world.section(await world.course(3, [{"courseId": base["_id"], "minScore": 5}]), 2, 8, 9)
    ex, reg = await both(world, sv, b)
    same(ex, reg, "PREREQUISITE_NOT_MET")
    assert [v["code"] for v in ex["violations"]] == ["PREREQUISITE_NOT_MET", "SCHEDULE_CONFLICT"]


async def test_code_from_another_semester_is_not_found(world: World) -> None:
    sv = await world.student()
    other_sem = (await world.db["semesters"].insert_one({"code": "ZZE-KHAC", "isCurrent": False})).inserted_id
    c = await world.course(3)
    await world.db["classsections"].insert_one(
        {"semesterId": other_sem, "courseId": c["_id"], "code": f"{c['code']}-01", "status": "open", "schedule": []}
    )
    assert await explain_for_student(world.db, sv.actor, f"{c['code']}-01", world.now) == {"found": False}
    assert await explain_for_student(world.db, sv.actor, "QQ9999-01", world.now) == {"found": False}
