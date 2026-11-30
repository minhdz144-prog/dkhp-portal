"""M2 — kịch bản demo/E2E của đợt nguyện vọng (`testkit preference-demo / preference-close /
preference-undo`) trên 1 "seed thu nhỏ": ngành 7480103, khóa 2024 (gồm SV demo 2451010001), chương trình
đào tạo học kỳ 6, 1 đợt trực tiếp đang mở cho MỌI khóa."""

from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from bson import ObjectId

from app.allocation.lottery import wish_canonical
from app.scripts import preference_kit as kit
from app.services import allocation_service as alloc
from app.services.preference_service import prefs_of, wish_courses
from tests.support.preference import PrefWorld, pw

__all__ = ["pw"]


async def mini_seed(w: PrefWorld) -> dict[str, Any]:
    major = (
        await w.db["majors"].insert_one({"code": kit.DEMO_MAJOR, "name": "KTPM thử", "facultyId": None})
    ).inserted_id
    courses = [await w.course(credits=3) for _ in range(4)]
    sections = []
    for i, c in enumerate(courses):
        sections.append(await w.section(c, 2 + i, 1, 3, capacity=4))  # -01: rộng
        sections.append(await w.section(c, 2 + i, 7, 9, capacity=1))  # -02: lớp ĐÔNG (1 chỗ)
    await w.db["curriculums"].insert_one(
        {
            "majorId": major,
            "cohort": 2024,
            "semesters": [{"index": 6, "courses": [{"courseId": c["_id"]} for c in courses]}],
        }
    )
    codes = [kit.DEMO_STUDENT] + [f"24510199{n:02d}" for n in range(1, 6)]
    docs = [
        {
            "_id": ObjectId(),
            "userId": ObjectId(),
            "studentCode": code,
            "fullName": f"SV {code}",
            "majorId": major,
            "cohort": 2024,
            "status": "dang-hoc",
            "enrollmentRevision": 0,
        }
        for code in codes
    ]
    await w.db["students"].insert_many(docs)
    now = datetime.now(UTC)
    direct = (
        await w.db["registrationperiods"].insert_one(
            {
                "semesterId": w.semester_id,
                "name": "Đợt 1 thử",
                "openAt": now - timedelta(days=1),
                "closeAt": now + timedelta(days=30),
                "cancelDeadline": now + timedelta(days=23),
                "targetCohorts": [],
                "targetMajorIds": [],
            }
        )
    ).inserted_id
    return {"major": major, "sections": sections, "students": docs, "direct": direct}


async def wishes_of(w: PrefWorld, period_id: str) -> dict[str, str]:
    rows = await w.db["coursepreferences"].find({"periodId": ObjectId(period_id)}).to_list()
    by_sid = {str(r["studentId"]): wish_canonical(wish_courses(r), prefs_of(r)) for r in rows}
    return by_sid


@pytest.fixture(scope="module")
async def seed(pw: PrefWorld) -> dict[str, Any]:
    return await mini_seed(pw)


async def test_demo_then_full_run_then_undo_restores_everything(pw: PrefWorld, seed: dict[str, Any]) -> None:
    direct_before = await pw.db["registrationperiods"].find_one({"_id": seed["direct"]})
    counts_before = [await pw.count(s) for s in seed["sections"]]

    out = await kit.preference_demo(pw.db, state="closed", tag="e2e")
    assert out["wishes"] == 5 and out["shifted"] == 1  # SV demo KHÔNG được sinh sẵn (tự nộp lúc bảo vệ)
    period = await pw.db["preferenceperiods"].find_one({"_id": ObjectId(out["periodId"])})
    assert period is not None and period["name"].startswith("[E2E] ") and "demo" not in period["name"].lower()
    moved = await pw.db["registrationperiods"].find_one({"_id": seed["direct"]})
    assert moved is not None and moved["openAt"] > period["closeAt"]  # thế giới đóng: đợt trực tiếp dời ra sau
    with pytest.raises(SystemExit):
        await kit.preference_demo(pw.db, state="closed", tag="e2e")  # còn kịch bản cũ → lỗi rõ
    first = await wishes_of(pw, out["periodId"])

    run_id = await pw.freeze(out["periodId"], at=(datetime.now(UTC) - pw.t0).total_seconds() / 60)
    res = await alloc.compute(pw.db, run_id, pw.admin, datetime.now(UTC))
    assert res["ok"] is True, res
    # M2: kịch bản có thiếu chỗ THẬT ở ≥ 2 học phần (40% ghim 1 lớp ĐÔNG) → bốc thăm thật sự quyết định ai được lớp
    rows = await pw.db["allocationresults"].find({"runId": ObjectId(run_id)}).to_list()
    short = {u["courseId"] for r in rows for u in r.get("unassigned") or [] if u["code"] == "CLASS_FULL"}
    assert len(short) >= 2, short
    for _ in range(20):
        r = await alloc.apply_chunk(pw.db, run_id, pw.admin, datetime.now(UTC))
        if r["data"]["done"]:
            break
    written = await pw.db["enrollments"].count_documents(
        {"classSectionId": {"$in": [s["_id"] for s in seed["sections"]]}}
    )
    assert written > 0

    undo = await kit.preference_undo(pw.db, tag="e2e")
    assert undo == {"periods": 1, "cancelled": written, "released": 0, "restored": 1}
    assert [await pw.count(s) for s in seed["sections"]] == counts_before
    assert (
        await pw.db["enrollments"].count_documents({"classSectionId": {"$in": [s["_id"] for s in seed["sections"]]}})
        == 0
    )
    # hoàn tác KHÔNG để lại thông báo nào của chính nó (kết quả phân bổ + "đã hủy đăng ký" do đường hủy của lõi
    # sinh ra) — thông báo thừa làm E2E chạy sau thấy 2 thông báo trùng tên (cổng bản build 25/11)
    users = [s["userId"] for s in seed["students"]]
    assert (
        await pw.db["notifications"].count_documents(
            {"userId": {"$in": users}, "type": {"$in": ["allocation.result", "enrollment.cancelled"]}}
        )
        == 0
    )
    # hủy qua ĐƯỜNG LÕI (AuditLog enrollment.cancel như SV tự hủy)
    assert (
        await pw.db["auditlogs"].count_documents(
            {"action": "enrollment.cancel", "targetId": {"$in": [s["_id"] for s in seed["sections"]]}}
        )
        == written
    )
    restored = await pw.db["registrationperiods"].find_one({"_id": seed["direct"]})
    assert restored is not None and direct_before is not None
    assert (restored["openAt"], restored["closeAt"], restored["cancelDeadline"]) == (
        direct_before["openAt"],
        direct_before["closeAt"],
        direct_before["cancelDeadline"],
    )
    for name in ("preferenceperiods", "coursepreferences", "allocationruns", "allocationresults"):
        assert (
            await pw.db[name].count_documents(
                {"tag": "e2e"} if name == "preferenceperiods" else {"periodId": ObjectId(out["periodId"])}
            )
            == 0
        )
    assert await kit.preference_undo(pw.db, tag="e2e") == {"periods": 0, "cancelled": 0, "released": 0, "restored": 0}

    # TẤT ĐỊNH: chạy lại kịch bản → CÙNG nguyện vọng cho từng SV
    again = await kit.preference_demo(pw.db, state="closed", tag="e2e")
    assert await wishes_of(pw, again["periodId"]) == first
    assert (await kit.preference_undo(pw.db, tag="e2e"))["periods"] == 1


async def test_close_makes_period_freezable_now(pw: PrefWorld, seed: dict[str, Any]) -> None:
    out = await kit.preference_demo(pw.db, state="open", tag="e2e")
    assert out["wishes"] == 5
    assert (await alloc.freeze(pw.db, out["periodId"], pw.admin, datetime.now(UTC)))["code"] == "TOO_EARLY"
    assert (await kit.preference_close(pw.db, tag="e2e"))["closed"] == 1
    res = await alloc.freeze(pw.db, out["periodId"], pw.admin, datetime.now(UTC))
    assert res["ok"] is True and res["data"]["participants"] == 5 and res["data"]["dropped"] == 0
    assert (await kit.preference_undo(pw.db, tag="e2e"))["periods"] == 1


def test_crowded_section_is_the_one_with_fewest_seats_left() -> None:
    secs: list[Any] = [{"id": "a", "code": "X-01"}, {"id": "b", "code": "X-02"}, {"id": "c", "code": "X-03"}]
    assert kit.crowded_section(secs, {"a": 9, "b": 2, "c": 5}) == "b"
    assert kit.crowded_section(secs, {"a": 3, "b": 3, "c": 7}) == "a"  # hòa → mã lớp nhỏ hơn (tất định)
    assert kit.crowded_section(secs, {"a": 0, "b": 2}) == "a"  # lớp đã đầy cũng là lớp "đông" (SV vẫn hay ghim)
    assert kit.crowded_section(secs[:1], {}) is None  # 1 lớp → ghim không có nghĩa


def test_refuses_unknown_database_without_force() -> None:
    with pytest.raises(SystemExit):
        kit.guard_db("dkhp_prod", False)
    kit.guard_db("dkhp_prod", True)
    kit.guard_db("dkhp", False)
