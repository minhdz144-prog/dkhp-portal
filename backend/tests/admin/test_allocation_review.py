"""Sửa theo REVIEW ĐỘC LẬP 25/11 (P1+P2 BLOCKED): chỗ giữ phải an toàn ở MỌI thời điểm, không chỉ lúc lần chạy "đang
ghi".

- #1 (High) "Đồng bộ sĩ số" chạy xen lúc DỪNG (đã `stopped`, chưa trả xong) hoặc ngay lúc lô cuối ghi xong → không
  được coi
  chỗ giữ là "rò" (nếu không: trừ 2 lần → enrolledCount < số Enrollment → vượt sĩ số).
- #2 trả chỗ CHỈ SAU khi kết quả mục đó đã ghi (CAS) · L1 người ghi khác vừa ghi chính lớp đó → không trả chỗ của
  người kia ·
  đã ghi rồi SV tự hủy → không ghi lại vào chỗ đã trả.
- #3 dừng khi mới chốt → API kết quả/kiểm toán báo NOT_READY (không lỗi 500) · #4 (H4) lớp có hàng chờ = 0 chỗ lúc
  phân bổ.
- L2 khóa tính quá hạn vẫn dừng được · L4 lỗi giữa lô nhả khóa 1 người ghi · L9 tiến độ tính cả bước lẻ.
"""

from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from bson import ObjectId
from pymongo.errors import PyMongoError

from app.core.db import Doc
from app.services import allocation_service as alloc
from app.services import class_section_service, preference_service
from tests.support.preference import OFF, PrefWorld, Sv, invariant_ok, pw

__all__ = ["pw"]

LATER = 30  # phút sau lúc tính → lớp "đã yên" với Đồng bộ sĩ số (≥ 5 phút)


async def enroll_direct(
    w: PrefWorld, sec: Doc, student_id: ObjectId | None = None, *, allocate_period: str | None = None
) -> None:
    """1 Enrollment thật ở lớp (đăng ký thẳng: tự giữ 1 chỗ mới). `allocate_period` = giả lập NGƯỜI GHI KHÁC vừa ghi
    chỗ GIỮ của nguyện vọng (có AuditLog `enrollment.allocate`, KHÔNG tăng sĩ số)."""
    sid = student_id or ObjectId()
    await w.db["enrollments"].insert_one(
        {
            "studentId": sid,
            "classSectionId": sec["_id"],
            "semesterId": w.semester_id,
            "courseId": sec["courseId"],
            "credits": 3,
            "createdAt": datetime.now(UTC),
        }
    )
    if allocate_period is None:
        await w.db["classsections"].update_one({"_id": sec["_id"]}, {"$inc": {"enrolledCount": 1}})
        return
    student = await w.db["students"].find_one({"_id": sid}, {"userId": 1})
    assert student is not None
    await w.db["auditlogs"].insert_one(
        {
            "action": "enrollment.allocate",
            "actorId": student["userId"],
            "actorRole": "system",
            "targetType": "ClassSection",
            "targetId": sec["_id"],
            "metadata": {"periodId": allocate_period},
            "createdAt": datetime.now(UTC),
        }
    )


async def held_world(w: PrefWorld, *, direct: int = 4, n: int = 3) -> tuple[str, str, list[Sv], Doc]:
    """1 lớp rộng: `direct` SV đã đăng ký thẳng + `n` SV được chia qua nguyện vọng (chỗ GIỮ, chưa ghi)."""
    pid = await w.period()
    c = await w.course()
    sec = await w.section(c, 6, 7, 9, capacity=20)
    for _ in range(direct):
        await enroll_direct(w, sec)
    svs = await w.students(n)
    for sv in svs:
        res = await w.wish(sv, pid, [(c, [])], OFF)
        assert res["ok"] is True, res
    run_id = await w.freeze(pid)
    await w.compute(run_id)
    assert await w.count(sec) == direct + n
    return pid, run_id, svs, sec


async def reconcile(w: PrefWorld) -> None:
    res = await class_section_service.reconcile_seat_counts(w.db, str(w.semester_id), w.admin, w.at(64 + LATER))
    assert res["ok"] is True, res


async def test_reconcile_during_stop_keeps_unreleased_held_seats(pw: PrefWorld) -> None:
    """#1: lần chạy đã sang `stopped` nhưng CHƯA trả chỗ (tiến trình bị ngắt / quá giờ) → đồng bộ không được hạ sĩ
    số."""
    _pid, run_id, _svs, sec = await held_world(pw)  # 4 thẳng + 3 giữ = 7
    await pw.db["allocationruns"].update_one({"_id": ObjectId(run_id)}, {"$set": {"status": "stopped", "lock": None}})
    await reconcile(pw)
    assert await pw.count(sec) == 7  # chỗ giữ chưa trả KHÔNG bị coi là rò
    again = await alloc.stop(pw.db, run_id, pw.admin, pw.at(65 + LATER))  # bấm "Dừng" lần nữa → trả nốt
    assert again["ok"] is True and again["data"]["released"] == 3
    assert await pw.count(sec) == await pw.enrolled(sec) == 4
    assert await invariant_ok(pw.db, pw.semester_id) == []


async def test_reconcile_reads_held_seats_before_counting(pw: PrefWorld, monkeypatch: pytest.MonkeyPatch) -> None:
    """#1 (khe hẹp): lô cuối ghi xong + lần chạy sang `applied` ĐÚNG lúc đồng bộ đang chạy → đọc "chỗ giữ" TRƯỚC khi
    đếm."""
    _pid, run_id, _svs, sec = await held_world(pw)
    real = class_section_service.held_section_ids

    async def racing(db: Any) -> set[str]:
        await pw.apply_all(run_id)  # lô ghi cuối chen vào giữa lúc đồng bộ
        return await real(db)

    monkeypatch.setattr(class_section_service, "held_section_ids", racing)
    await reconcile(pw)
    assert await pw.count(sec) == await pw.enrolled(sec) == 7
    assert await invariant_ok(pw.db, pw.semester_id) == []


async def test_seat_given_back_only_after_outcome_recorded(pw: PrefWorld, monkeypatch: pytest.MonkeyPatch) -> None:
    """#2: SV tự đăng ký thẳng chính lớp được chia (sau lúc tính) → trả chỗ giữ; kết quả mục đó PHẢI ghi trước khi trả
    (sự cố giữa 2 bước = thừa 1 chỗ, chiều an toàn; ngược lại chạy lại sẽ trả lần 2)."""
    _pid, run_id, svs, sec = await held_world(pw, direct=0, n=1)
    await enroll_direct(pw, sec, svs[0].student_id)  # 1 giữ + 1 thẳng = 2
    pending_at_release: list[int] = []
    real = alloc.release_seat

    async def spy(db: Any, section_id: ObjectId, where: str) -> None:
        pending_at_release.append(
            await db["allocationresults"].count_documents(
                {
                    "runId": ObjectId(run_id),
                    "apply.sections": {"$elemMatch": {"sectionId": str(section_id), "outcome": None}},
                }
            )
        )
        await real(db, section_id, where)

    monkeypatch.setattr(alloc, "release_seat", spy)
    await pw.apply_all(run_id)
    assert pending_at_release == [0]
    r = await pw.db["allocationresults"].find_one({"runId": ObjectId(run_id)})
    assert r is not None and r["apply"]["sections"][0]["outcome"] == "already_direct"
    assert await pw.count(sec) == await pw.enrolled(sec) == 1


async def test_other_writer_wrote_same_section_keeps_its_seat(pw: PrefWorld, monkeypatch: pytest.MonkeyPatch) -> None:
    """L1: khóa quá hạn → người ghi khác vừa ghi CHÍNH lớp đó cho SV (dùng chỗ giữ) → lần ghi này đụng trùng →
    "already",
    KHÔNG trả chỗ người kia đã dùng."""
    pid, run_id, svs, sec = await held_world(pw, direct=0, n=1)
    real = alloc.load_register_context

    async def racing(db: Any, student: Doc, section_id: ObjectId) -> Any:
        loaded = await real(db, student, section_id)
        await enroll_direct(pw, sec, svs[0].student_id, allocate_period=pid)
        return loaded

    monkeypatch.setattr(alloc, "load_register_context", racing)
    await pw.apply_all(run_id)
    r = await pw.db["allocationresults"].find_one({"runId": ObjectId(run_id)})
    assert r is not None and r["apply"]["sections"][0]["outcome"] == "already"
    assert await pw.count(sec) == await pw.enrolled(sec) == 1
    assert await invariant_ok(pw.db, pw.semester_id) == []


async def test_written_then_student_cancelled_is_not_written_again(pw: PrefWorld) -> None:
    """#2: đã ghi (dùng chỗ giữ) nhưng kết quả mục chưa kịp lưu, rồi SV tự hủy (chỗ trả theo đường hủy) → ghi lại
    KHÔNG được
    tạo Enrollment mới không có chỗ giữ phía sau (AuditLog `enrollment.allocate` cho biết chỗ giữ đã dùng)."""
    _pid, run_id, _svs, sec = await held_world(pw, direct=0, n=1)
    await pw.apply_all(run_id)
    await pw.db["allocationresults"].update_one(
        {"runId": ObjectId(run_id)}, {"$set": {"apply.sections.0.outcome": None, "apply.status": "pending"}}
    )
    await pw.db["allocationruns"].update_one({"_id": ObjectId(run_id)}, {"$set": {"status": "applying"}})
    await pw.db["enrollments"].delete_one({"classSectionId": sec["_id"]})  # SV tự hủy: xóa + trả chỗ
    await pw.db["classsections"].update_one({"_id": sec["_id"]}, {"$inc": {"enrolledCount": -1}})
    await pw.apply_all(run_id)
    assert await pw.count(sec) == await pw.enrolled(sec) == 0
    assert await invariant_ok(pw.db, pw.semester_id) == []


async def test_stop_before_compute_reports_not_ready_instead_of_crashing(pw: PrefWorld) -> None:
    """#3: dừng khi mới CHỐT (chưa phân bổ) → kết quả không có lượt/lớp → API báo NOT_READY, không lỗi 500."""
    pid = await pw.period()
    c = await pw.course()
    await pw.section(c, 7, 1, 3, capacity=5)
    svs = await pw.students(2)
    for sv in svs:
        assert (await pw.wish(sv, pid, [(c, [])], OFF))["ok"] is True
    run_id = await pw.freeze(pid)
    assert (await alloc.stop(pw.db, run_id, pw.admin, pw.at(64)))["ok"] is True
    assert (await alloc.list_results(pw.db, run_id, 1, 50))["code"] == "NOT_READY"
    assert (await alloc.audit_run(pw.db, run_id))["code"] == "NOT_READY"
    assert (await preference_service.get_result(pw.db, svs[0].actor, pid))["code"] == "NOT_READY"
    assert (await preference_service.get_verification(pw.db, svs[0].actor, pid))["code"] == "NOT_READY"


async def test_waitlisted_section_has_no_seats_for_allocation(pw: PrefWorld) -> None:
    """#4 (H4): lớp CÓ người trong danh sách chờ → 0 chỗ khi phân bổ (chỗ trống thuộc hàng chờ — công bằng T5.05)."""
    pid = await pw.period()
    c = await pw.course()
    waiting = await pw.section(c, 2, 4, 6, capacity=10)
    other = await pw.section(c, 4, 4, 6, capacity=10)
    entry = await pw.db["waitlistentries"].insert_one(
        {
            "classSectionId": waiting["_id"],
            "studentId": ObjectId(),
            "semesterId": pw.semester_id,
            "courseId": c["_id"],
            "createdAt": pw.at(0),
        }
    )
    try:
        svs = await pw.students(3)
        for sv in svs:
            assert (await pw.wish(sv, pid, [(c, [])], OFF))["ok"] is True
        run_id = await pw.freeze(pid)
        await pw.compute(run_id)
        run = await pw.db["allocationruns"].find_one({"_id": ObjectId(run_id)})
        assert run is not None
        assert run["held"].get(str(waiting["_id"]), 0) == 0
        assert run["held"][str(other["_id"])] == 3
    finally:
        await pw.db["waitlistentries"].delete_one({"_id": entry.inserted_id})


async def test_stale_compute_can_be_stopped(pw: PrefWorld) -> None:
    """L2: lệnh tính chết giữa chừng (khóa tính quá 5 phút) → vẫn DỪNG được (không kẹt học kỳ mãi ở
    `PREFERENCE_ACTIVE`)."""
    pid = await pw.period()
    c = await pw.course()
    await pw.section(c, 7, 4, 6, capacity=5)
    for sv in await pw.students(1):
        assert (await pw.wish(sv, pid, [(c, [])], OFF))["ok"] is True
    run_id = await pw.freeze(pid)
    await pw.db["allocationruns"].update_one(
        {"_id": ObjectId(run_id)}, {"$set": {"status": "computing", "computeLock": {"token": "chet", "at": pw.at(64)}}}
    )
    assert (await alloc.stop(pw.db, run_id, pw.admin, pw.at(66)))["code"] == "BUSY"  # khóa còn hạn → đang tính thật
    assert (await alloc.stop(pw.db, run_id, pw.admin, pw.at(64 + 6)))["ok"] is True


async def test_error_mid_batch_releases_writer_lock(pw: PrefWorld, monkeypatch: pytest.MonkeyPatch) -> None:
    """L4: lỗi CSDL giữa lô → nhả khóa 1 người ghi ngay (lô sau / tab khác ghi tiếp được, không phải đợi 5 phút)."""
    _pid, run_id, _svs, sec = await held_world(pw, direct=0, n=2)

    async def boom(*_a: Any, **_k: Any) -> Any:
        raise PyMongoError("mất kết nối (giả lập)")

    monkeypatch.setattr(alloc, "_apply_section", boom)
    with pytest.raises(PyMongoError):
        await alloc.apply_chunk(pw.db, run_id, pw.admin, pw.at(65))
    run = await pw.db["allocationruns"].find_one({"_id": ObjectId(run_id)})
    assert run is not None and run["lock"] is None
    monkeypatch.undo()
    await pw.apply_all(run_id)
    assert await pw.count(sec) == await pw.enrolled(sec) == 2


async def test_reconcile_between_outcome_and_release_is_blocked_by_busy_mark(
    pw: PrefWorld, monkeypatch: pytest.MonkeyPatch
) -> None:
    """#1 (khe hẹp nhất): mục vừa có kết quả (rời "đang giữ") nhưng chỗ CHƯA trả mà "Đồng bộ sĩ số" chen vào
    → lớp đã được đánh dấu bận (chạm `updatedAt`) trước đó → đồng bộ bỏ qua (giờ THẬT; lớp vốn đã "yên" từ 10 phút
    trước)."""
    _pid, run_id, svs, sec = await held_world(pw, direct=2, n=1)
    await enroll_direct(pw, sec, svs[0].student_id)  # SV tự đăng ký thẳng → mục của SV sẽ trả chỗ giữ (already_direct)
    await pw.db["classsections"].update_one(
        {"_id": sec["_id"]}, {"$set": {"updatedAt": datetime.now(UTC) - timedelta(minutes=10)}}
    )
    real = alloc.release_seat

    async def racing(db: Any, section_id: ObjectId, where: str) -> None:
        res = await class_section_service.reconcile_seat_counts(db, str(pw.semester_id), pw.admin, datetime.now(UTC))
        assert res["ok"] is True, res
        await real(db, section_id, where)

    monkeypatch.setattr(alloc, "release_seat", racing)
    await pw.apply_all(run_id)
    assert await pw.count(sec) == await pw.enrolled(sec) == 3
    assert await invariant_ok(pw.db, pw.semester_id) == []
