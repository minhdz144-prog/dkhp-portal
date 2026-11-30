"""T14.02 — học phí của SINH VIÊN (Gđ 14, P2 — CHỈ ĐỌC): `GET /me/tuition` + sổ cái TÍNH.

Sổ cái không ghi khi đăng ký: phải thu = Σ `Enrollment.credits` × đơn giá học kỳ, tính lúc đọc → đăng ký/hủy (lõi KHÔNG
đổi dòng nào) tự phản ánh; dòng phiếu báo lấy TC từ `Enrollment.credits` (cùng nguồn với tổng — RT13). SV chỉ đọc được
của CHÍNH mình (theo phiên, không nhận mã SV → không IDOR).
"""

from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from bson import ObjectId
from httpx import AsyncClient
from pymongo.asynchronous.database import AsyncDatabase

from app.core.db import Doc
from app.services import enrollment_service
from app.services.tuition_service import get_my_tuition, ledger, pick_semester
from tests.support.auth import Api, login_as
from tests.support.world import World, world

__all__ = ["world"]

PRICE = 1_000_000


# ---------------------------------------------------------------- sổ cái thuần


def test_ledger_statuses() -> None:
    assert ledger(8, PRICE) == {
        "credits": 8,
        "due": 8_000_000,
        "paid": 0,
        "refunded": 0,
        "balance": 8_000_000,
        "status": "owing",
    }
    assert ledger(8, PRICE, paid=8_000_000)["status"] == "settled"
    over = ledger(5, PRICE, paid=8_000_000)
    assert over["balance"] == -3_000_000 and over["status"] == "credit"
    assert ledger(5, PRICE, paid=8_000_000, refunded=3_000_000)["status"] == "settled"
    assert ledger(0, PRICE)["status"] == "settled"


def test_pick_semester_prefers_current_priced_then_newest_priced() -> None:
    cur_priced = {"_id": 1, "isCurrent": True, "tuitionPerCredit": 1}
    cur_plain = {"_id": 2, "isCurrent": True}
    newest = {"_id": 3, "tuitionPerCredit": 1}
    assert pick_semester([cur_priced, newest], cur_priced) is cur_priced
    assert pick_semester([newest], cur_plain) is newest
    assert pick_semester([], cur_plain) is cur_plain
    assert pick_semester([], None) is None


# ---------------------------------------------------------------- L1, L2: theo lõi đăng ký thật


@pytest.fixture
async def priced_world(world: World) -> AsyncIterator[World]:
    await world.db["semesters"].update_one({"_id": world.semester_id}, {"$set": {"tuitionPerCredit": PRICE}})
    yield world
    await world.db["semesters"].update_one({"_id": world.semester_id}, {"$unset": {"tuitionPerCredit": ""}})


async def test_l1_due_follows_enrollments_register_and_cancel(priced_world: World) -> None:
    w = priced_world
    sv = await w.student()
    a, b, c = await w.course(3), await w.course(3), await w.course(2)
    sections = [await w.section(a, 2, 1, 3), await w.section(b, 3, 1, 3), await w.section(c, 4, 1, 3)]
    for s in sections:
        res = await enrollment_service.register_class(w.db, sv.actor, str(s["_id"]), w.now)
        assert res["ok"], res
    view = await get_my_tuition(w.db, sv.actor, None, w.now)
    assert view is not None and view["published"] is True
    assert view["ledger"]["credits"] == 8 and view["ledger"]["due"] == 8_000_000
    assert [i["courseCode"] for i in view["items"]] == sorted([a["code"], b["code"], c["code"]])
    assert sum(i["amount"] for i in view["items"]) == view["ledger"]["due"]

    # SV tự hủy 1 lớp 3 TC (lõi đăng ký, KHÔNG sửa dòng nào) → 5 tr
    res = await enrollment_service.cancel_enrollment(w.db, sv.actor, str(sections[0]["_id"]), w.now)
    assert res["ok"], res
    view = await get_my_tuition(w.db, sv.actor, None, w.now)
    assert view is not None and view["ledger"]["due"] == 5_000_000

    # PĐT hủy lớp (Gđ 13) = xóa Enrollment của lớp → sổ tự giảm (tính lúc đọc, không có bút toán nào để quên)
    await w.db["enrollments"].delete_many({"classSectionId": sections[2]["_id"]})
    view = await get_my_tuition(w.db, sv.actor, None, w.now)
    assert view is not None and view["ledger"]["due"] == 3_000_000 and len(view["items"]) == 1


async def test_l2_items_use_enrollment_credits_not_current_course_credits(priced_world: World) -> None:
    w = priced_world
    sv = await w.student()
    course = await w.course(3)
    sec = await w.section(course, 5, 1, 3)
    assert (await enrollment_service.register_class(w.db, sv.actor, str(sec["_id"]), w.now))["ok"]
    await w.db["courses"].update_one({"_id": course["_id"]}, {"$set": {"credits": 4}})  # PĐT sửa SAU khi SV đăng ký
    view = await get_my_tuition(w.db, sv.actor, None, w.now)
    assert view is not None
    assert view["items"] == [
        {
            "courseCode": course["code"],
            "courseName": course["name"],
            "sectionCode": sec["code"],
            "credits": 3,
            "amount": 3_000_000,
        },
    ]
    assert view["ledger"]["due"] == 3_000_000


# ---------------------------------------------------------------- L5, TM8: qua HTTP với phiên thật


class Fixture:
    def __init__(self, db: AsyncDatabase[Doc], api: Api, student_id: ObjectId, priced: ObjectId, plain: ObjectId):
        self.db, self.api, self.student_id, self.priced, self.plain = db, api, student_id, priced, plain


_n = iter(range(1, 10_000))


async def _student(db: AsyncDatabase[Doc], user_id: ObjectId) -> ObjectId:
    n = next(_n)
    doc = {
        "userId": user_id,
        "studentCode": f"ZZM{n:06d}",
        "fullName": f"SV học phí {n}",
        "majorId": ObjectId(),
        "cohort": 2024,
        "status": "dang-hoc",
        "enrollmentRevision": 0,
    }
    return (await db["students"].insert_one(doc)).inserted_id


async def _semester(db: AsyncDatabase[Doc], code: str, **extra: Any) -> ObjectId:
    now = datetime(2027, 2, 1, tzinfo=UTC)
    doc = {
        "code": code,
        "name": f"HK {code}",
        "academicYear": "2026-2027",
        "term": 2,
        "minCredits": 6,
        "maxCredits": 25,
        "isCurrent": False,
        "startDate": now,
        "endDate": now + timedelta(days=120),
        **extra,
    }
    return (await db["semesters"].insert_one(doc)).inserted_id


async def _enroll(db: AsyncDatabase[Doc], student_id: ObjectId, semester_id: ObjectId, credits: int) -> None:
    n = next(_n)
    course = (
        await db["courses"].insert_one({"code": f"ZZW{n:04d}", "name": f"HP {n}", "credits": credits})
    ).inserted_id
    sec = (
        await db["classsections"].insert_one({"code": f"ZZW{n:04d}-01", "semesterId": semester_id, "courseId": course})
    ).inserted_id
    await db["enrollments"].insert_one(
        {
            "studentId": student_id,
            "classSectionId": sec,
            "semesterId": semester_id,
            "courseId": course,
            "credits": credits,
            "createdAt": datetime.now(UTC),
        }
    )


@pytest.fixture
async def fx(client: AsyncClient, db_test: AsyncDatabase[Doc]) -> Fixture:
    api = await login_as(client, db_test, "student")
    sid = await _student(db_test, api.oid)
    n = next(_n)
    priced = await _semester(
        db_test, f"ZZH-P{n}", tuitionPerCredit=PRICE, tuitionDueAt=datetime(2027, 3, 15, tzinfo=UTC)
    )
    plain = await _semester(db_test, f"ZZH-N{n}")
    return Fixture(db_test, api, sid, priced, plain)


async def test_l5_unpublished_semester_is_not_an_error(fx: Fixture) -> None:
    await _enroll(fx.db, fx.student_id, fx.plain, 3)
    res = await fx.api.call("GET", f"/me/tuition?semesterId={fx.plain}")
    assert res["ok"] and res["data"]["published"] is False
    assert res["data"]["items"] == [] and res["data"]["ledger"]["due"] == 0


async def test_l5_unknown_semester_is_not_found(fx: Fixture) -> None:
    for bad in (str(ObjectId()), "khong-phai-id"):
        res = await fx.api.call("GET", f"/me/tuition?semesterId={bad}")
        assert res["ok"] is False and res["code"] == "NOT_FOUND", bad


async def test_l5_overdue_only_when_balance_and_past_due(fx: Fixture) -> None:
    await _enroll(fx.db, fx.student_id, fx.priced, 3)
    before = await get_my_tuition(fx.db, fx.api.actor, str(fx.priced), datetime(2027, 3, 1, tzinfo=UTC))
    after = await get_my_tuition(fx.db, fx.api.actor, str(fx.priced), datetime(2027, 3, 16, tzinfo=UTC))
    assert before is not None and after is not None
    assert before["overdue"] is False and after["overdue"] is True
    assert after["semester"]["tuitionDueAt"] == "2027-03-15T00:00:00.000Z"
    assert after["serverNow"] == "2027-03-16T00:00:00.000Z"


async def test_l5_student_without_classes_is_empty(fx: Fixture) -> None:
    res = await fx.api.call("GET", f"/me/tuition?semesterId={fx.priced}")
    assert res["ok"] and res["data"]["published"] is True
    assert res["data"]["items"] == [] and res["data"]["ledger"] == ledger(0, PRICE)


async def test_l5_only_students(client: AsyncClient, db_test: AsyncDatabase[Doc]) -> None:
    for role in ("admin", "lecturer"):
        other = await login_as(client, db_test, role)
        assert (await other.raw("GET", "/me/tuition")).status_code == 403


async def test_tm8_student_id_in_query_is_ignored(fx: Fixture, client: AsyncClient) -> None:
    """IDOR: SV A thêm `studentId` của SV B vào truy vấn vẫn chỉ thấy của chính mình (route không có tham số đó)."""
    b_api = await login_as(client, fx.db, "student")
    b_sid = await _student(fx.db, b_api.oid)
    await _enroll(fx.db, fx.student_id, fx.priced, 2)
    await _enroll(fx.db, b_sid, fx.priced, 5)
    res = await fx.api.call("GET", f"/me/tuition?semesterId={fx.priced}&studentId={b_sid}")
    assert res["ok"] and res["data"]["ledger"]["credits"] == 2


async def test_semesters_list_has_only_priced(fx: Fixture) -> None:
    res = await fx.api.call("GET", f"/me/tuition?semesterId={fx.priced}")
    codes = {s["code"] for s in res["data"]["semesters"]}
    priced = await fx.db["semesters"].find_one({"_id": fx.priced})
    plain = await fx.db["semesters"].find_one({"_id": fx.plain})
    assert priced is not None and plain is not None
    assert priced["code"] in codes and plain["code"] not in codes
