"""LẦN PHÂN BỔ (Gđ 12): chốt (H9, C8) · tính + GIỮ CHỖ (C2, C6) · ghi (đúng 1 thông báo / AuditLog) ·
dừng (H10) · chạy thử (H3) · kiểm toán 6 bước (H8) · PĐT can thiệp lúc đang giữ chỗ (C5) ·
đổi học kỳ hiện tại (H9) · bảng kết quả (H6)."""

import json
from typing import Any

import pytest
from bson import ObjectId

from app.schemas.admin import ClassSectionInput, SemesterInput
from app.services import allocation_service as alloc
from app.services import class_section_service, enrollment_service, semester_service
from tests.support.preference import OFF, PrefWorld, Sv, invariant_ok, pw

__all__ = ["pw"]


async def market(w: PrefWorld, n_students: int = 10) -> tuple[str, list[Sv], list[Any], list[Any]]:
    """Đợt + 3 học phần (lớp khan hiếm) + n SV nộp nguyện vọng. Trả (mã đợt, SV, học phần, lớp)."""
    pid = await w.period()
    c1, c2, c3 = await w.course(), await w.course(), await w.course(credits=2)
    s11, s12 = await w.section(c1, 2, 1, 3, capacity=3), await w.section(c1, 3, 1, 3, capacity=2)
    s21 = await w.section(c2, 2, 4, 6, capacity=4)
    s22 = await w.section(c2, 4, 1, 3, capacity=2)
    s31 = await w.section(c3, 2, 1, 2, capacity=5)  # trùng s11
    svs = await w.students(n_students)
    for i, sv in enumerate(svs):
        order = [(c1, []), (c2, [] if i % 3 else [s21]), (c3, [])] if i % 2 else [(c2, []), (c3, []), (c1, [s12])]
        res = await w.wish(sv, pid, order, {**OFF, "compactDays": i % 2 == 0})
        assert res["ok"] is True, res
    return pid, svs, [c1, c2, c3], [s11, s12, s21, s22, s31]


async def counts(w: PrefWorld, sections: list[Any]) -> dict[str, int]:
    return {s["code"]: await w.count(s) for s in sections}


async def test_freeze_rules(pw: PrefWorld) -> None:
    pid, _svs, courses, _ = await market(pw, 3)
    assert (await alloc.freeze(pw.db, pid, pw.admin, pw.at(61)))["code"] == "TOO_EARLY"  # < đóng + 2 phút
    # nguyện vọng lưu lúc ≥ giờ đóng (lệnh lưu "chạy dở") → bị loại khi chốt
    late = await pw.student()
    await pw.db["coursepreferences"].insert_one(
        {
            "periodId": ObjectId(pid),
            "studentId": late.student_id,
            "userId": late.user_id,
            "courses": [{"courseId": courses[0]["_id"], "sectionIds": []}],
            "prefs": OFF,
            "nonce": "0" * 32,
            "receipt": "f" * 64,
            "commitmentSeen": "x",
            "updatedAt": pw.at(60),
        }
    )
    res = await alloc.freeze(pw.db, pid, pw.admin, pw.at(62))
    assert res["ok"] is True and res["data"]["participants"] == 3 and res["data"]["dropped"] == 1
    run = await pw.db["allocationruns"].find_one({"_id": ObjectId(res["data"]["runId"])})
    assert run is not None and run["status"] == "frozen" and run["randomness"]["mode"] == "fake"
    assert "f" * 64 not in run["receipts"] and run["receipts"] == sorted(run["receipts"])
    assert (await alloc.freeze(pw.db, pid, pw.admin, pw.at(63)))["code"] == "ALREADY_FROZEN"
    assert await pw.db["allocationresults"].count_documents({"runId": run["_id"]}) == 3
    assert await pw.db["auditlogs"].count_documents({"action": "admin.allocation_freeze", "targetId": run["_id"]}) == 1


async def test_closed_world_blocks_freeze_and_compute(pw: PrefWorld) -> None:
    """C8: đợt trực tiếp trùng đối tượng từng MỞ trong [mở, bây giờ] của đợt nguyện vọng → chặn chốt + tính."""
    pid, _, _, _ = await market(pw, 2)
    direct = await pw.direct_period(start=61, end=62, cohorts=[])  # mở chớp nhoáng SAU giờ đóng, trước lúc chốt
    assert (await alloc.freeze(pw.db, pid, pw.admin, pw.at(63)))["code"] == "FCFS_OVERLAP"
    await pw.db["registrationperiods"].delete_one({"_id": direct})
    run_id = await pw.freeze(pid)
    direct = await pw.direct_period(start=63.5, end=200, cohorts=[2025])
    assert (await alloc.compute(pw.db, run_id, pw.admin, pw.at(64)))["code"] == "FCFS_OVERLAP"
    await pw.db["registrationperiods"].delete_one({"_id": direct})
    assert (await alloc.compute(pw.db, run_id, pw.admin, pw.at(64)))["ok"] is True


async def test_compute_holds_exactly_k_seats_then_apply_writes_through_core(pw: PrefWorld) -> None:
    """C2 + ghi: mỗi lớp tăng ĐÚNG số lượt được chia; ghi qua `commit_with_held_seat` không giữ thêm chỗ; bất biến;
    đúng 1 thông báo / SV, đúng 1 AuditLog `admin.allocation_apply`."""
    pid, svs, _, sections = await market(pw, 10)
    before = await counts(pw, sections)
    run_id = await pw.freeze(pid)
    data = await pw.compute(run_id)
    run = await pw.db["allocationruns"].find_one({"_id": ObjectId(run_id)})
    assert run is not None and run["status"] == "computed" and run["secret"] and run["seed"]
    held = run["held"]
    after = await counts(pw, sections)
    by_code = {s["code"]: str(s["_id"]) for s in sections}
    for code in before:
        assert after[code] == before[code] + held.get(by_code[code], 0), code
    assert data["heldSeats"] == sum(held.values()) > 0
    assert await invariant_ok(pw.db, pw.semester_id) == []
    # kết quả đã có (ẩn với SV) + trạng thái ghi "pending" cho từng lớp được chia
    results = await pw.db["allocationresults"].find({"runId": run["_id"]}).to_list()
    assert sorted(r["position"] for r in results) == list(range(1, len(svs) + 1))
    assert sum(len(r["picks"]) for r in results) == sum(held.values())
    await pw.apply_all(run_id)
    assert await counts(pw, sections) == after  # ghi = dùng chỗ ĐÃ giữ, không giữ thêm
    for s in sections:
        assert await pw.enrolled(s) == await pw.count(s), s["code"]
    assert await invariant_ok(pw.db, pw.semester_id) == []
    for sv in svs:
        assert await pw.db["notifications"].count_documents({"userId": sv.user_id, "type": "allocation.result"}) == 1
    picks = sum(len(r["picks"]) for r in results)
    assert (
        await pw.db["auditlogs"].count_documents({"action": "enrollment.allocate", "metadata.periodId": pid}) == picks
    )
    assert await pw.db["auditlogs"].count_documents({"action": "admin.allocation_apply", "targetId": run["_id"]}) == 1
    done = await pw.db["allocationruns"].find_one({"_id": run["_id"]})
    assert done is not None and done["status"] == "applied" and done["lock"] is None
    again = await alloc.apply_chunk(pw.db, run_id, pw.admin, pw.at(70))
    assert again["ok"] and again["data"]["done"] is True  # ghi lại khi đã xong: không làm gì
    assert await pw.db["auditlogs"].count_documents({"action": "admin.allocation_apply", "targetId": run["_id"]}) == 1


async def test_apply_never_holds_extra_seats_when_class_has_room(pw: PrefWorld) -> None:
    """Ghi lô dùng ĐÚNG chỗ đã giữ lúc tính. Lỗi "giữ thêm chỗ khi ghi" (gọi lại `reserve_seat`) CHỈ lộ ra ở lớp còn
    dư chỗ — lớp đầy thì lệnh giữ thêm thất bại âm thầm (đột biến (b) lọt qua kịch bản khan hiếm, 25/11)."""
    pid = await pw.period()
    c = await pw.course()
    roomy = await pw.section(c, 5, 1, 3, capacity=20)
    svs = await pw.students(3)
    for sv in svs:
        res = await pw.wish(sv, pid, [(c, [])], OFF)
        assert res["ok"] is True, res
    run_id = await pw.freeze(pid)
    await pw.compute(run_id)
    assert await pw.count(roomy) == 3  # giữ đúng 3 chỗ lúc tính
    await pw.apply_all(run_id)
    assert await pw.count(roomy) == await pw.enrolled(roomy) == 3
    assert await invariant_ok(pw.db, pw.semester_id) == []


async def test_each_batch_stays_within_budget(pw: PrefWorld, monkeypatch: pytest.MonkeyPatch) -> None:
    """Mỗi lô ghi KHÔNG vượt hạn (M3 25/11: lô dài nhất 12,6 s > 12 s vì chỉ kiểm hạn ở đầu mỗi SV).
    Trước MỖI bước, dự báo bằng bước chậm nhất đã gặp trong lô; lô nào cũng ghi ≥ 1 bước (không đứng yên).
    Đồng hồ giả: mỗi lớp tốn đúng 1 s."""
    pid = await pw.period()
    courses = [await pw.course() for _ in range(4)]
    sections = [await pw.section(c, day, 1, 3, capacity=10) for day, c in enumerate(courses, start=2)]
    svs = await pw.students(2)
    for sv in svs:
        res = await pw.wish(sv, pid, [(c, []) for c in courses], OFF)
        assert res["ok"] is True, res
    run_id = await pw.freeze(pid)
    await pw.compute(run_id)
    clock = [0.0]
    real = alloc._apply_section  # pyright: ignore[reportPrivateUsage]

    async def slow(*args: Any, **kw: Any) -> Any:
        clock[0] += 1.0
        return await real(*args, **kw)

    monkeypatch.setattr(alloc, "_apply_section", slow)
    spans: list[float] = []
    for _ in range(10):
        start = clock[0]
        r = await alloc.apply_chunk(pw.db, run_id, pw.admin, pw.at(65), budget_s=3.5, clock=lambda: clock[0])
        spans.append(clock[0] - start)
        if r["data"]["done"]:
            break
    # 8 lớp × 1 s, hạn 3,5 s → 3 + 3 + 2 (bản cũ: lô đầu ghi trọn 4 lớp của SV 1 = 4 s > hạn)
    assert spans == [3.0, 3.0, 2.0], spans
    for sv in svs:
        assert await pw.db["notifications"].count_documents({"userId": sv.user_id, "type": "allocation.result"}) == 1
    assert [await pw.enrolled(s) for s in sections] == [2, 2, 2, 2]
    assert await invariant_ok(pw.db, pw.semester_id) == []


async def test_outsider_cannot_take_held_seats(pw: PrefWorld) -> None:
    """C6 (red team RT1): mọi chỗ trống của lớp là chỗ GIỮ → người ngoài đăng ký thẳng nhận CLASS_FULL; người được
    chia vẫn ghi được."""
    pid = await pw.period()
    c = await pw.course()
    s = await pw.section(c, 2, 1, 3, capacity=2)
    winners = await pw.students(2)
    for sv in winners:
        assert (await pw.wish(sv, pid, [(c, [])]))["ok"] is True
    await pw.direct_period(start=-600, end=600, cohorts=[2024])  # kênh trực tiếp của khóa KHÁC (không trùng đối tượng)
    run_id = await pw.freeze(pid)
    await pw.compute(run_id)
    outsider = await pw.student(cohort=2024)
    res = await enrollment_service.register_class(pw.db, outsider.actor, str(s["_id"]), pw.at(64))
    assert res["code"] == "CLASS_FULL"
    await pw.apply_all(run_id)
    assert await pw.enrolled(s) == 2 and await pw.count(s) == 2


async def test_seats_changed_during_compute_writes_nothing_then_retries(pw: PrefWorld, monkeypatch: Any) -> None:
    """C2b: ảnh chụp cũ (chỗ còn "ảo") → 1 lớp không giữ đủ → hủy CẢ transaction (không kết quả, không chỗ giữ) →
    tính lại."""
    pid, _, _, sections = await market(pw, 6)
    run_id = await pw.freeze(pid)
    real = alloc.load_market
    calls = {"n": 0}

    async def stale(db: Any, semester_id: Any) -> Any:
        m = await real(db, semester_id)
        calls["n"] += 1
        if calls["n"] == 1:
            m["remaining"] = {k: v + 50 for k, v in m["remaining"].items()}  # lần 1: tưởng còn rất nhiều chỗ
        return m

    monkeypatch.setattr(alloc, "load_market", stale)
    before = await counts(pw, sections)
    data = await pw.compute(run_id)
    assert calls["n"] == 2  # lần 1 hủy, lần 2 ghi
    run = await pw.db["allocationruns"].find_one({"_id": ObjectId(run_id)})
    assert run is not None and run["status"] == "computed"
    assert sum((await counts(pw, sections)).values()) == sum(before.values()) + data["heldSeats"]
    assert await invariant_ok(pw.db, pw.semester_id) == []

    # luôn hụt → báo "sĩ số thay đổi liên tục", trả lần chạy về `frozen`, KHÔNG ghi gì
    pid2, _, _, sections2 = await market(pw, 4)
    run2 = await pw.freeze(pid2)

    async def always(db: Any, semester_id: Any) -> Any:
        m = await real(db, semester_id)
        m["remaining"] = {k: v + 50 for k, v in m["remaining"].items()}
        return m

    monkeypatch.setattr(alloc, "load_market", always)
    before2 = await counts(pw, sections2)
    res = await alloc.compute(pw.db, run2, pw.admin, pw.at(64))
    assert res["code"] == "SEATS_CHANGING"
    doc = await pw.db["allocationruns"].find_one({"_id": ObjectId(run2)})
    assert doc is not None and doc["status"] == "frozen" and doc.get("secret") is None and doc.get("held") is None
    assert await counts(pw, sections2) == before2
    assert await pw.db["allocationresults"].count_documents({"runId": ObjectId(run2), "picks": {"$exists": True}}) == 0


async def test_stop_releases_unwritten_seats_once(pw: PrefWorld) -> None:
    """H10: dừng → trả ĐÚNG số chỗ giữ của lớp chưa ghi; chạy lại (giả sự cố) không trả 2 lần."""
    pid, _, _, sections = await market(pw, 8)
    before = await counts(pw, sections)
    run_id = await pw.freeze(pid)
    held = (await pw.compute(run_id))["heldSeats"]
    res = await alloc.stop(pw.db, run_id, pw.admin, pw.at(66))
    assert res["ok"] and res["data"]["released"] == held
    assert await counts(pw, sections) == before
    again = await alloc.stop(pw.db, run_id, pw.admin, pw.at(67))
    assert again["ok"] and again["data"]["released"] == 0
    assert await counts(pw, sections) == before
    assert (await alloc.apply_chunk(pw.db, run_id, pw.admin, pw.at(68)))["code"] == "BAD_STATE"
    assert (
        await pw.db["auditlogs"].count_documents({"action": "admin.allocation_stop", "targetId": ObjectId(run_id)}) == 1
    )


async def test_dry_run_reports_only_aggregates(pw: PrefWorld) -> None:
    """H3: chạy thử — không có dữ liệu từng SV; lần thứ 2 cùng lúc → bận."""
    pid, svs, _, _ = await market(pw, 6)
    res = await alloc.dry_run(pw.db, pid, 5, pw.at(0))
    assert res["ok"] is True and res["data"]["runs"] == 5
    text = json.dumps(res)
    for sv in svs:
        assert sv.code not in text and str(sv.student_id) not in text
    assert all(c["code"].startswith("ZZN") for c in res["data"]["courses"])
    await pw.db["preferenceperiods"].update_one({"_id": ObjectId(pid)}, {"$set": {"dryRunUntil": pw.at(5)}})
    assert (await alloc.dry_run(pw.db, pid, 5, pw.at(0)))["code"] == "BUSY"


async def test_audit_six_checks_and_tamper_detection(pw: PrefWorld) -> None:
    """H8: 6 kiểm ✓; sửa nguyện vọng giữ biên nhận → ① ✗; sửa lớp được chia → ④ ✗; xóa 1 Enrollment → ⑤ ✗; đổi sĩ
    số → ⑥."""
    pid, _, _, sections = await market(pw, 6)
    run_id = await pw.freeze(pid)
    await pw.compute(run_id)
    await pw.apply_all(run_id)
    res = await alloc.audit_run(pw.db, run_id)
    assert res["ok"] is True
    assert [c["ok"] for c in res["data"]["checks"]] == [True] * 6, res["data"]["checks"]

    rid = ObjectId(run_id)
    victim = await pw.db["allocationresults"].find_one({"runId": rid, "picks.0": {"$exists": True}})
    assert victim is not None

    async def check(n: int) -> bool:
        return (await alloc.audit_run(pw.db, run_id))["data"]["checks"][n - 1]["ok"]

    courses = victim["input"]["courses"]
    await pw.db["allocationresults"].update_one(
        {"_id": victim["_id"]}, {"$set": {"input.courses": [*reversed(courses), courses[0]]}}
    )
    assert await check(1) is False
    await pw.db["allocationresults"].update_one({"_id": victim["_id"]}, {"$set": {"input.courses": courses}})
    assert await check(1) is True
    picks = victim["picks"]
    await pw.db["allocationresults"].update_one({"_id": victim["_id"]}, {"$set": {"picks": []}})
    assert await check(4) is False
    await pw.db["allocationresults"].update_one({"_id": victim["_id"]}, {"$set": {"picks": picks}})
    assert await check(4) is True
    enrollment_id = victim["apply"]["sections"][0].get("enrollmentId")
    gone = await pw.db["enrollments"].find_one_and_delete({"_id": ObjectId(enrollment_id)})
    assert gone is not None and await check(5) is False
    await pw.db["enrollments"].insert_one(gone)
    assert await check(5) is True
    await pw.db["classsections"].update_one({"_id": sections[2]["_id"]}, {"$inc": {"capacity": 7}})
    six = (await alloc.audit_run(pw.db, run_id))["data"]["checks"][5]
    assert six["ok"] is False and any("sĩ số" in " ".join(i.get("changes", [])) for i in six["items"])


async def test_admin_cannot_break_held_seats(pw: PrefWorld) -> None:
    """C5: lúc đang giữ chỗ — hạ sĩ số dưới số đã giữ → CAPACITY_TOO_LOW; đổi lịch → RUN_APPLYING; đồng bộ sĩ số
    không đụng."""
    pid = await pw.period()
    c = await pw.course()
    s = await pw.section(c, 2, 1, 3, capacity=3)
    for sv in await pw.students(3):
        assert (await pw.wish(sv, pid, [(c, [])]))["ok"] is True
    run_id = await pw.freeze(pid)
    await pw.compute(run_id)
    assert await pw.count(s) == 3 and await pw.enrolled(s) == 0

    def form(capacity: int, start: int) -> ClassSectionInput:
        return ClassSectionInput(
            semesterId=str(pw.semester_id),
            courseId=str(c["_id"]),
            code=s["code"],
            lecturerId=None,
            capacity=capacity,
            minToOpen=0,
            schedule=[
                {"dayOfWeek": 2, "startPeriod": start, "endPeriod": start + 2, "weeks": list(range(1, 16)), "room": ""}
            ],  # type: ignore[list-item]
        )

    low = await class_section_service.save_class_section(pw.db, str(s["_id"]), form(2, 1), pw.admin, pw.at(65))
    assert low["code"] == "CAPACITY_TOO_LOW"
    moved = await class_section_service.save_class_section(pw.db, str(s["_id"]), form(3, 4), pw.admin, pw.at(65))
    assert moved["code"] == "RUN_APPLYING"
    room_only = form(4, 1)
    room_only.schedule[0].room = "A.101"
    assert (await class_section_service.save_class_section(pw.db, str(s["_id"]), room_only, pw.admin, pw.at(65)))["ok"]
    await pw.db["classsections"].update_one(
        {"_id": s["_id"]}, {"$set": {"updatedAt": pw.at(-600)}}
    )  # trông "yên" 10 giờ
    res = await class_section_service.reconcile_seat_counts(pw.db, str(pw.semester_id), pw.admin, pw.at(66))
    assert res["ok"] and all(f["code"] != s["code"] for f in res["data"]["fixed"])
    assert await pw.count(s) == 3  # KHÔNG bị hạ về 0 (số Enrollment) — chỗ đang giữ hợp lệ
    await pw.apply_all(run_id)
    assert await pw.enrolled(s) == 3 and await invariant_ok(pw.db, pw.semester_id) == []


async def test_current_semester_locked_while_preference_active(pw: PrefWorld) -> None:
    """H9 (RT15): còn đợt nguyện vọng chưa xong → không đổi được học kỳ hiện tại; không xóa được học kỳ có đợt."""
    await pw.period()
    other = SemesterInput(
        academicYear="2027-2028", term=1, name="", startDate="2027-08-01", endDate="2027-12-31",
        minCredits=10, maxCredits=25, isCurrent=True,
    )  # fmt: skip
    res = await semester_service.save_semester(pw.db, None, other, pw.admin)
    assert res["code"] == "PREFERENCE_ACTIVE"
    assert (await semester_service.delete_semester(pw.db, str(pw.semester_id), pw.admin))["code"] == "IN_USE"
    current = await pw.db["semesters"].find_one({"isCurrent": True})
    assert current is not None and current["_id"] == pw.semester_id


async def test_results_table_only_after_done(pw: PrefWorld) -> None:
    pid, svs, _, _ = await market(pw, 4)
    run_id = await pw.freeze(pid)
    await pw.compute(run_id)
    assert (await alloc.list_results(pw.db, run_id, 1, 50))["code"] == "NOT_READY"
    await pw.apply_all(run_id)
    res = await alloc.list_results(pw.db, run_id, 1, 50)
    assert res["ok"] and res["data"]["total"] == len(svs)
    assert [r["position"] for r in res["data"]["items"]] == list(range(1, len(svs) + 1))
