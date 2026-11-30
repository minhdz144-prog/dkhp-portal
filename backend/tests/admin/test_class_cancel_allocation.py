"""Gđ 13 × Gđ 12 (H8, red team RT14): hủy lớp ĐÃ ghi kết quả nguyện vọng → kiểm toán bước 5 ("Lớp đã ghi có
Enrollment thật") không được báo ĐỎ: Enrollment thiếu MÀ có nhật ký `enrollment.cancel` (theo enrollmentId) = "đã hủy
sau khi ghi". Enrollment bị xóa KHÔNG có nhật ký (can thiệp dữ liệu) → vẫn ĐỎ.
"""

from datetime import timedelta

from bson import ObjectId

from app.schemas.admin import ClassCancelInput
from app.services import allocation_service as alloc
from app.services import class_cancel_service as cc
from tests.support.preference import OFF, PrefWorld, pw

__all__ = ["pw"]


async def test_h8_audit_step5_after_class_cancel(pw: PrefWorld) -> None:
    pid = await pw.period()
    c1, c2 = await pw.course(), await pw.course()
    s1 = await pw.section(c1, 2, 1, 3, capacity=10)
    s2 = await pw.section(c2, 3, 1, 3, capacity=10)
    a, b = await pw.students(2)
    for sv in (a, b):
        assert (await pw.wish(sv, pid, [(c1, []), (c2, [])], OFF))["ok"] is True
    run_id = await pw.freeze(pid)
    await pw.compute(run_id)
    await pw.apply_all(run_id)
    assert await pw.enrolled(s1) == 2 and await pw.enrolled(s2) == 2

    async def step5() -> dict:
        return (await alloc.audit_run(pw.db, run_id))["data"]["checks"][4]

    assert (await step5())["ok"] is True
    # học kỳ của PrefWorld đã "bắt đầu" (−30 ngày) → dời sang tương lai để hủy được
    await pw.db["semesters"].update_one({"_id": pw.semester_id}, {"$set": {"startDate": pw.t0 + timedelta(days=60)}})
    at = pw.at(200)  # đợt nguyện vọng đóng lúc +60′, đã ghi xong → không còn đợt nào chặn
    data = ClassCancelInput(reason="room_unavailable", note="", confirmCode=s1["code"], expectedEnrolled=2)
    res = await cc.cancel_class_section(pw.db, str(s1["_id"]), data, pw.admin, at)
    assert res["ok"] is True, res
    for _ in range(10):
        step = await cc.continue_cancel(pw.db, str(s1["_id"]), pw.admin, at)
        if step["data"]["done"]:
            break
    assert await pw.enrolled(s1) == 0

    five = await step5()
    assert five["ok"] is True, five
    assert "đã hủy sau khi ghi" in five["detail"]

    # can thiệp: xóa Enrollment của lớp kia KHÔNG qua đường hủy (không nhật ký) → vẫn ĐỎ
    gone = await pw.db["enrollments"].find_one_and_delete({"classSectionId": s2["_id"]})
    assert gone is not None
    tampered = await step5()
    assert tampered["ok"] is False and str(ObjectId(gone["_id"])) in tampered["items"], tampered
