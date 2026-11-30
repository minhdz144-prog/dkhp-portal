"""Gđ 13 — kịch bản demo/E2E hủy lớp (`testkit class-cancel-*`), red team RT1, RT9, RT10.

- K1: chạy nhầm DB (vd. `dkhp_prod` do `$env:MONGODB_URI` thắng `.env.local`) → THOÁT trước khi chạm dữ liệu;
  fixture / pending / undo chỉ `dkhp` / `dkhp_pytest` KỂ CẢ khi có `--force`.
- K2: 2 kịch bản cùng dời đợt (nguyện vọng ↔ hủy lớp) → loại trừ lẫn nhau.
- K3: đóng → mở lại trả ĐÚNG ngày gốc; đóng 2 lần không đè ngày gốc; fixture + undo chỉ đụng dữ liệu của fixture.
"""

import secrets
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase

from app.core.db import Doc
from app.scripts import class_cancel_kit as kit
from app.scripts import preference_kit

DAY = timedelta(days=1)
MIN = timedelta(minutes=1)


class _TrapDb:
    """DB giả tên `dkhp_prod`: đụng tới collection nào là test ĐỎ (chốt chặn phải chạy TRƯỚC mọi truy vấn)."""

    name = "dkhp_prod"

    def __getitem__(self, key: str) -> Any:
        raise AssertionError(f"đã chạm collection {key} trên DB {self.name}")


@pytest.mark.parametrize("force", [False, True])
async def test_k1_wrong_database_exits_before_touching_data(force: bool) -> None:
    trap: Any = _TrapDb()
    if not force:  # đóng / mở lại: --force mới cho DB khác (như kịch bản nguyện vọng)
        with pytest.raises(SystemExit):
            await kit.class_cancel_close(trap, force=False)
        with pytest.raises(SystemExit):
            await kit.class_cancel_reopen(trap, force=False)
    for call in (kit.class_cancel_fixture, kit.class_cancel_pending, kit.class_cancel_undo):
        with pytest.raises(SystemExit):
            await call(trap, tag="e2e", force=force)  # kể cả --force


@pytest.fixture
async def kw(db_test: AsyncDatabase[Doc]) -> AsyncIterator[dict[str, Any]]:
    """Học kỳ hiện tại RIÊNG: đợt đang mở (mọi khóa) + đợt đã đóng lâu + đợt còn xa."""
    now = datetime.now(UTC).replace(microsecond=0)
    await db_test["semesters"].update_many({"isCurrent": True}, {"$set": {"isCurrent": False}})
    sem = {
        "code": f"ZZK-{ObjectId()}",
        "name": "Học kỳ kiểm thử kịch bản hủy lớp",
        "academicYear": "2026-2027",
        "term": 2,
        "startDate": now + 60 * DAY,
        "endDate": now + 180 * DAY,
        "minCredits": 0,
        "maxCredits": 30,
        "isCurrent": True,
    }
    sid = (await db_test["semesters"].insert_one(sem)).inserted_id
    periods = db_test["registrationperiods"]
    open_ = {
        "semesterId": sid,
        "name": "ZZK đợt đang mở",
        "openAt": now - 2 * DAY,
        "closeAt": now + 10 * DAY,
        "cancelDeadline": now + 7 * DAY,
        "targetCohorts": [],
        "targetMajorIds": [],
    }
    old = {**open_, "name": "ZZK đợt cũ", "openAt": now - 30 * DAY, "closeAt": now - 20 * DAY, "cancelDeadline": None}
    far = {**open_, "name": "ZZK đợt còn xa", "openAt": now + 40 * DAY, "closeAt": now + 45 * DAY}
    ids = [(await periods.insert_one(p)).inserted_id for p in (open_, old, far)]
    yield {
        "db": db_test,
        "now": now,
        "semester": sid,
        "open": ids[0],
        "old": ids[1],
        "far": ids[2],
        "orig": [open_, old, far],
    }
    await periods.delete_many({"semesterId": sid})
    await db_test["semesters"].update_one({"_id": sid}, {"$set": {"isCurrent": False}})


async def test_k3_close_then_reopen_restores_exact_dates(kw: dict[str, Any]) -> None:
    db, now = kw["db"], kw["now"]
    out = await kit.class_cancel_close(db, tag="demo", now=now)
    assert out["database"] == "dkhp_pytest" and out["closed"] == 1, out
    p = await db["registrationperiods"].find_one({"_id": kw["open"]})
    assert p is not None
    assert p["closeAt"] == now - 6 * MIN and p["cancelDeadline"] == now - 6 * MIN
    assert p["testkitRestore"]["tag"] == "demo"
    for key in ("old", "far"):  # đợt không chặn hủy lớp: KHÔNG đụng
        other = await db["registrationperiods"].find_one({"_id": kw[key]})
        assert other is not None and "testkitRestore" not in other

    again = await kit.class_cancel_close(db, tag="demo", now=now + 10 * MIN)  # chạy lại: KHÔNG đè ngày gốc
    assert again["closed"] == 0
    p = await db["registrationperiods"].find_one({"_id": kw["open"]})
    assert p is not None and p["testkitRestore"]["closeAt"] == kw["orig"][0]["closeAt"]

    with pytest.raises(SystemExit):  # đợt đang bị kịch bản khác (tag khác) đóng → từ chối
        await kit.class_cancel_close(db, tag="khac", now=now)

    back = await kit.class_cancel_reopen(db, tag="demo")
    assert back["reopened"] == 1, back
    p = await db["registrationperiods"].find_one({"_id": kw["open"]})
    assert p is not None and "testkitRestore" not in p
    orig = kw["orig"][0]
    assert (p["openAt"], p["closeAt"], p["cancelDeadline"]) == (orig["openAt"], orig["closeAt"], orig["cancelDeadline"])


async def test_k2_preference_and_cancel_scripts_exclude_each_other(kw: dict[str, Any]) -> None:
    db, now = kw["db"], kw["now"]
    pid = (await db["preferenceperiods"].insert_one({"semesterId": kw["semester"], "createdBy": "testkit"})).inserted_id
    try:
        with pytest.raises(SystemExit):
            await kit.class_cancel_close(db, tag="demo", now=now)
    finally:
        await db["preferenceperiods"].delete_one({"_id": pid})
    await kit.class_cancel_close(db, tag="demo", now=now)
    try:
        with pytest.raises(SystemExit):
            await preference_kit.preference_demo(db, now=now)
    finally:
        await kit.class_cancel_reopen(db, tag="demo")


async def _mini_catalog(db: AsyncDatabase[Doc]) -> dict[str, Any]:
    """5 học phần chưa có lớp + 1 GV + 8 SV khóa 2023 (ngoài K2024 KTPM)."""
    base = secrets.randbelow(900) + 100
    courses = [
        {
            "code": f"ZZQ{n}{base:03d}",
            "name": f"Học phần kịch bản {n}",
            "credits": 2,
            "prerequisites": [],
            "isActive": True,
        }
        for n in range(5)
    ]
    await db["courses"].insert_many(courses)
    lec = {
        "lecturerCode": f"zzq{base}",
        "fullName": "GV Kịch Bản",
        "academicTitle": "",
        "userId": ObjectId(),
        "facultyId": None,
    }
    await db["lecturers"].insert_one(lec)
    students = [
        {
            "_id": ObjectId(),
            "userId": ObjectId(),
            "studentCode": f"23517{n:05d}",
            "fullName": f"SV kịch bản {n}",
            "majorId": ObjectId(),
            "cohort": 2023,
            "status": "dang-hoc",
            "enrollmentRevision": 0,
        }
        for n in range(8)
    ]
    await db["students"].insert_many(students)
    return {"courses": courses, "lecturer": lec, "students": students}


async def test_k3_fixture_and_undo_touch_only_fixture_data(kw: dict[str, Any]) -> None:
    db = kw["db"]
    await _mini_catalog(db)
    before = {c: await db[c].count_documents({}) for c in ("classsections", "enrollments", "waitlistentries")}
    out = await kit.class_cancel_fixture(db, tag="e2e")
    classes = out["classes"]
    assert set(classes) == {"A", "B", "C", "D", "E"}, out
    assert len(classes["A"]["students"]) == 2 and len(classes["A"]["waiting"]) == 1
    assert classes["C"]["course"] == classes["D"]["course"] != classes["B"]["course"]
    a = await db["classsections"].find_one({"_id": ObjectId(classes["A"]["id"])})
    assert a is not None and (a["capacity"], a["minToOpen"], a["enrolledCount"]) == (2, 2, 2)
    with pytest.raises(SystemExit):  # chạy lại khi chưa dọn → từ chối (không tạo trùng)
        await kit.class_cancel_fixture(db, tag="e2e")

    await kit.class_cancel_close(db, tag="e2e")
    pending = await kit.class_cancel_pending(db, tag="e2e")
    e = await db["classsections"].find_one({"_id": ObjectId(classes["E"]["id"])})
    assert e is not None and e["status"] == "cancelled" and e["enrolledCount"] == 1, (pending, e)

    gone = await kit.class_cancel_undo(db, tag="e2e")
    assert gone["classes"] == 5, gone
    after = {c: await db[c].count_documents({}) for c in ("classsections", "enrollments", "waitlistentries")}
    assert after == before
    assert await db["testkit_fixtures"].count_documents({"tag": "e2e"}) == 0
    p = await db["registrationperiods"].find_one({"_id": kw["open"]})
    assert p is not None and "testkitRestore" not in p and p["closeAt"] == kw["orig"][0]["closeAt"]
    assert (await kit.class_cancel_undo(db, tag="e2e"))["classes"] == 0  # chạy lại an toàn
