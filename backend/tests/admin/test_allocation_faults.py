"""ĐIỂM CẮT + ĐỒNG THỜI của lần phân bổ (Gđ 12, red team RT2/RT4/RT5) — trạng thái DB DỰNG SẴN như vừa tắt máy giữa
chừng.

C3 ghi lại sau sự cố: (a) vừa tính xong · (b) đã commit 1 lớp nhưng chưa lưu kết quả lớp · (c) mọi lớp của 1 SV xong
nhưng chưa đánh dấu SV · (d) mọi SV xong nhưng lần chạy chưa `applied` → ra ĐÚNG trạng thái của lần ghi liền 1 mạch.
C4 1 người ghi (khóa thuê 5 phút, mất khóa → dừng ngay) · C7 2 lệnh tính song song / khóa tính quá hạn.
"""

import asyncio
from datetime import timedelta
from typing import Any

from bson import ObjectId
from pymongo.errors import PyMongoError

from app.services import allocation_service as alloc
from app.services import enrollment_service
from tests.support.preference import PrefWorld, Sv, invariant_ok, pw

__all__ = ["pw"]


async def computed_run(w: PrefWorld, n: int = 5) -> tuple[str, list[Sv], list[Any]]:
    pid = await w.period()
    a, b = await w.course(), await w.course()
    sa = await w.section(a, 2, 1, 3, capacity=4)
    sb = await w.section(b, 3, 1, 3, capacity=4)
    svs = await w.students(n)
    for sv in svs:
        assert (await w.wish(sv, pid, [(a, []), (b, [])]))["ok"] is True
    run_id = await w.freeze(pid)
    await w.compute(run_id)
    return run_id, svs, [sa, sb]


async def final_state(w: PrefWorld, run_id: str, svs: list[Sv], sections: list[Any]) -> dict[str, Any]:
    rid = ObjectId(run_id)
    return {
        "enrollments": sorted(
            (str(e["studentId"]), str(e["classSectionId"]))
            for e in await w.db["enrollments"].find({"classSectionId": {"$in": [s["_id"] for s in sections]}}).to_list()
        ),
        "counts": [await w.count(s) for s in sections],
        "notes": [
            await w.db["notifications"].count_documents({"userId": sv.user_id, "type": "allocation.result"})
            for sv in svs
        ],
        "applyAudits": await w.db["auditlogs"].count_documents({"action": "admin.allocation_apply", "targetId": rid}),
        "status": (await w.db["allocationruns"].find_one({"_id": rid}) or {})["status"],
    }


def expected(run_picks: list[tuple[str, str]], svs: list[Sv], counts: list[int]) -> dict[str, Any]:
    return {
        "enrollments": sorted(run_picks),
        "counts": counts,
        "notes": [1] * len(svs),
        "applyAudits": 1,
        "status": "applied",
    }


async def picks_of(w: PrefWorld, run_id: str) -> list[tuple[str, str]]:
    rows = await w.db["allocationresults"].find({"runId": ObjectId(run_id)}).to_list()
    return [(str(r["studentId"]), pk["sectionId"]) for r in rows for pk in r.get("picks") or []]


async def test_c3a_apply_right_after_compute(pw: PrefWorld) -> None:
    run_id, svs, sections = await computed_run(pw)
    counts = [await pw.count(s) for s in sections]
    picks = await picks_of(pw, run_id)
    await pw.apply_all(run_id)
    assert await final_state(pw, run_id, svs, sections) == expected(picks, svs, counts)


async def test_c3b_enrollment_committed_but_outcome_not_saved(pw: PrefWorld) -> None:
    """Tắt máy NGAY sau commit 1 lớp, trước khi lưu kết quả lớp đó → lần sau thấy Enrollment CỦA LẦN CHẠY NÀY →
    `already`, KHÔNG giữ thêm chỗ (red team RT4: bản cũ gọi lại reserve_seat → báo sai CLASS_FULL / thừa chỗ)."""
    run_id, svs, sections = await computed_run(pw)
    counts = [await pw.count(s) for s in sections]
    picks = await picks_of(pw, run_id)
    first = await pw.db["allocationresults"].find_one({"runId": ObjectId(run_id), "position": 1})
    assert first is not None and first["picks"]
    run = await pw.db["allocationruns"].find_one({"_id": ObjectId(run_id)})
    student = await pw.db["students"].find_one({"_id": first["studentId"]})
    sid = first["picks"][0]["sectionId"]
    assert student is not None
    ctx = await enrollment_service.load_register_context(pw.db, student, ObjectId(sid))
    held = await pw.db["classsections"].find_one({"_id": ObjectId(sid)}, {"enrolledCount": 1, "capacity": 1})
    assert isinstance(ctx, enrollment_service.RegisterContext) and held is not None
    await enrollment_service.commit_with_held_seat(
        pw.db,
        ctx,
        held,
        first["userId"],
        "system",
        "enrollment.allocate",
        str(run["periodId"]),  # type: ignore[arg-type, index]
    )
    await pw.apply_all(run_id)
    assert await final_state(pw, run_id, svs, sections) == expected(picks, svs, counts)
    again = await pw.db["allocationresults"].find_one({"_id": first["_id"]})
    assert again is not None and again["apply"]["sections"][0]["outcome"] == "already"
    assert await invariant_ok(pw.db, pw.semester_id) == []


async def test_c3c_all_sections_done_student_not_marked(pw: PrefWorld) -> None:
    """Mọi lớp của SV đã ghi + lưu kết quả lớp, chưa kịp transaction "đã ghi + thông báo" → lần sau: đúng 1 thông
    báo."""
    run_id, svs, sections = await computed_run(pw)
    counts = [await pw.count(s) for s in sections]
    picks = await picks_of(pw, run_id)
    await pw.apply_all(run_id)
    first = await pw.db["allocationresults"].find_one({"runId": ObjectId(run_id), "position": 1})
    assert first is not None
    # quay ngược: SV đầu "chưa đánh dấu", chưa có thông báo; lần chạy chưa xong
    await pw.db["allocationresults"].update_one({"_id": first["_id"]}, {"$set": {"apply.status": "pending"}})
    await pw.db["notifications"].delete_many({"userId": first["userId"], "type": "allocation.result"})
    await pw.db["allocationruns"].update_one({"_id": ObjectId(run_id)}, {"$set": {"status": "applying"}})
    await pw.db["auditlogs"].delete_many({"action": "admin.allocation_apply", "targetId": ObjectId(run_id)})
    await pw.apply_all(run_id)
    assert await final_state(pw, run_id, svs, sections) == expected(picks, svs, counts)


async def test_c3e_mark_transaction_fails_once_still_exactly_one_notice(pw: PrefWorld, monkeypatch: Any) -> None:
    """Transaction "SV đã ghi + thông báo" hỏng 1 lần (mất kết nối lúc commit) → lô dừng, lần sau ghi lại
    → ĐÚNG 1 thông báo.
    Thông báo gửi NGOÀI transaction (trước/sau đánh dấu) sẽ trùng hoặc mất ở đúng chỗ này (red team RT5)."""
    run_id, svs, _sections = await computed_run(pw, 3)
    real = alloc.with_transaction
    failed = {"n": 0}

    async def flaky(fn: Any) -> Any:
        if getattr(fn, "__name__", "") == "mark" and failed["n"] == 0:
            failed["n"] += 1
            raise PyMongoError("mất kết nối lúc commit (giả lập)")
        return await real(fn)

    monkeypatch.setattr(alloc, "with_transaction", flaky)
    first = await alloc.apply_chunk(pw.db, run_id, pw.admin, pw.at(65))
    assert first["ok"] and first["data"]["stalled"] is True and failed["n"] == 1
    monkeypatch.setattr(alloc, "with_transaction", real)
    await pw.apply_all(run_id)
    for sv in svs:
        assert await pw.db["notifications"].count_documents({"userId": sv.user_id, "type": "allocation.result"}) == 1
    assert await invariant_ok(pw.db, pw.semester_id) == []


async def test_c3d_everyone_done_run_not_marked(pw: PrefWorld) -> None:
    run_id, svs, sections = await computed_run(pw)
    counts = [await pw.count(s) for s in sections]
    picks = await picks_of(pw, run_id)
    await pw.apply_all(run_id)
    await pw.db["allocationruns"].update_one({"_id": ObjectId(run_id)}, {"$set": {"status": "applying"}})
    await pw.db["auditlogs"].delete_many({"action": "admin.allocation_apply", "targetId": ObjectId(run_id)})
    await pw.apply_all(run_id)
    assert await final_state(pw, run_id, svs, sections) == expected(picks, svs, counts)


async def test_c4_single_writer_lease(pw: PrefWorld, monkeypatch: Any) -> None:
    """C4: đang có người ghi (khóa còn hạn) → `busy`; khóa quá 5 phút → giành được; người ghi cũ mất khóa → dừng ở
    lớp kế."""
    run_id, _svs, sections = await computed_run(pw)
    rid = ObjectId(run_id)
    await pw.db["allocationruns"].update_one(
        {"_id": rid}, {"$set": {"lock": {"token": "khac", "heartbeatAt": pw.at(64)}}}
    )
    res = await alloc.apply_chunk(pw.db, run_id, pw.admin, pw.at(65))
    assert res["ok"] and res["data"]["busy"] is True and res["data"]["applied"] == 0
    # người ghi kia "chết": khóa quá 5 phút → lệnh mới giành được và ghi
    real = alloc._apply_section  # pyright: ignore[reportPrivateUsage]
    calls = {"n": 0}

    async def steal_after_first(*args: Any) -> Any:
        out = await real(*args)
        calls["n"] += 1
        if calls["n"] == 1:  # ngay sau lớp đầu tiên, 1 lệnh khác (quá hạn khóa của mình) giành khóa
            await pw.db["allocationruns"].update_one(
                {"_id": rid}, {"$set": {"lock": {"token": "ke-cuop", "heartbeatAt": pw.at(200)}}}
            )
        return out

    monkeypatch.setattr(alloc, "_apply_section", steal_after_first)
    res = await alloc.apply_chunk(pw.db, run_id, pw.admin, pw.at(64) + timedelta(minutes=6))
    assert res["ok"] and res["data"]["busy"] is True
    assert calls["n"] == 1  # mất khóa → KHÔNG ghi tiếp lớp nào
    written = await pw.db["allocationresults"].count_documents({"runId": rid, "apply.sections.outcome": "done"})
    assert written == 1
    monkeypatch.setattr(alloc, "_apply_section", real)
    # khóa của "kẻ cướp" còn hạn tới 200' → ghi tiếp sau đó (tiếp tục đúng con trỏ, không trùng)
    for _ in range(20):
        res = await alloc.apply_chunk(pw.db, run_id, pw.admin, pw.at(206))
        if res["data"]["done"]:
            break
    assert res["data"]["done"] is True
    assert await invariant_ok(pw.db, pw.semester_id) == []
    for s in sections:
        assert await pw.enrolled(s) == await pw.count(s)


async def test_c4_parallel_applies_never_double_write(pw: PrefWorld) -> None:
    run_id, svs, sections = await computed_run(pw, 6)
    picks = await picks_of(pw, run_id)
    for _ in range(10):
        outs = await asyncio.gather(*(alloc.apply_chunk(pw.db, run_id, pw.admin, pw.at(65)) for _ in range(3)))
        if any(o["data"]["done"] for o in outs):
            break
    state = await final_state(pw, run_id, svs, sections)
    assert state["enrollments"] == sorted(picks) and state["notes"] == [1] * len(svs) and state["applyAudits"] == 1


async def test_c7_parallel_compute_holds_once(pw: PrefWorld) -> None:
    pid = await pw.period()
    a = await pw.course()
    s = await pw.section(a, 2, 1, 3, capacity=10)
    svs = await pw.students(4)
    for sv in svs:
        assert (await pw.wish(sv, pid, [(a, [])]))["ok"] is True
    run_id = await pw.freeze(pid)
    outs = await asyncio.gather(*(alloc.compute(pw.db, run_id, pw.admin, pw.at(64)) for _ in range(3)))
    assert sum(1 for o in outs if o["ok"]) == 1, outs
    assert {o.get("code") for o in outs if not o["ok"]} <= {"BUSY", "ALREADY_COMPUTED"}
    assert await pw.count(s) == 4  # giữ chỗ ĐÚNG 1 lần
    assert (
        await pw.db["auditlogs"].count_documents({"action": "admin.allocation_run", "targetId": ObjectId(run_id)}) == 1
    )


async def test_c7_stale_compute_lock_can_be_reclaimed(pw: PrefWorld) -> None:
    pid = await pw.period()
    a = await pw.course()
    s = await pw.section(a, 2, 1, 3, capacity=10)
    sv = await pw.student()
    assert (await pw.wish(sv, pid, [(a, [])]))["ok"] is True
    run_id = await pw.freeze(pid)
    rid = ObjectId(run_id)
    await pw.db["allocationruns"].update_one(
        {"_id": rid}, {"$set": {"status": "computing", "computeLock": {"token": "chet", "at": pw.at(64)}}}
    )
    assert (await alloc.compute(pw.db, run_id, pw.admin, pw.at(65)))["code"] == "BUSY"
    assert (await alloc.compute(pw.db, run_id, pw.admin, pw.at(70)))["ok"] is True  # khóa tính quá 5 phút → giành lại
    assert await pw.count(s) == 1
