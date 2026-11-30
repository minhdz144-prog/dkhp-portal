"""Gđ 13 — khe hở DUY NHẤT không có `enrolledCount` che khi hủy lớp: VÀO HÀNG CHỜ.

`join_waitlist` đọc trạng thái lớp TRƯỚC khi chèn mục chờ. PĐT hủy lớp + gỡ hàng chờ chen đúng giữa 2 bước đó → mục chờ
mồ côi ở lớp đã hủy (không ai gỡ, SV tưởng vẫn đang chờ). Vá: đọc lại trạng thái SAU khi chèn — hủy = đổi trạng thái (1)
→ gỡ hàng chờ (2); vào hàng = chèn (a) → đọc lại (b): (a) trước (2) ⇒ (2) gỡ; (a) sau (2) ⇒ (b) sau (1) ⇒ thấy
"cancelled" → tự gỡ.
"""

from typing import Any

import pytest

from app.services import enrollment_service
from tests.support.class_cancel import CancelWorld, cw, invariant_ok

__all__ = ["cw"]


async def test_c4_join_waitlist_while_class_is_cancelled(cw: CancelWorld, monkeypatch: pytest.MonkeyPatch) -> None:
    sec = await cw.section(await cw.course(), capacity=1)
    holder, late = await cw.students(2)
    await cw.register(holder, sec)  # lớp ĐẦY → được vào hàng chờ
    real = enrollment_service.load_enrolled
    fired = False

    async def cancel_in_between(*args: Any, **kwargs: Any) -> Any:
        # chạy SAU bước đọc trạng thái lớp của join_waitlist, TRƯỚC lúc chèn mục chờ
        nonlocal fired
        if not fired:
            fired = True
            assert (await cw.cancel(sec))["ok"] is True
            step = await cw.sweep(sec)  # gỡ hàng chờ (chưa có ai) + dọn SV đang học
            assert step["waitingRemoved"] == 0
        return await real(*args, **kwargs)

    monkeypatch.setattr(enrollment_service, "load_enrolled", cancel_in_between)
    res = await enrollment_service.join_waitlist(cw.db, late.actor, str(sec["_id"]), cw.at(-90))
    assert fired
    assert res["ok"] is False and res["code"] == "CLASS_NOT_AVAILABLE", res
    assert await cw.db["waitlistentries"].count_documents({"classSectionId": sec["_id"]}) == 0  # không mồ côi
    assert await cw.db["auditlogs"].count_documents({"action": "waitlist.join", "targetId": sec["_id"]}) == 0


async def test_m2_student_cancel_in_cancelled_class_does_not_drain_waitlist(cw: CancelWorld) -> None:
    """Review M2: lớp HỦY DỞ (chưa dọn) gặp đợt điều chỉnh tự mở theo giờ → SV tự hủy đăng ký lớp đó. Chỗ của SV KHÔNG
    được "chuyển" cho người chờ (lớp đã hủy): không rút ai khỏi hàng, trả chỗ; người chờ do lượt dọn của PĐT gỡ — kèm
    lý do đã lưu + nhật ký `waitlist.leave` (không phải thông báo `waitlist.skipped` thiếu nhật ký)."""
    sec = await cw.section(await cw.course(), capacity=1)
    holder, waiting = await cw.students(2)
    await cw.register(holder, sec)
    await cw.wait(waiting, sec)
    assert (await cw.cancel(sec, "lecturer_unavailable"))["ok"] is True  # lệnh 1, CHƯA dọn
    await cw.period(30, 90, cancel_deadline=90)  # đợt điều chỉnh đã lưu từ trước, tự mở theo giờ
    res = await enrollment_service.cancel_enrollment(cw.db, holder.actor, str(sec["_id"]), cw.at(31))
    assert res["ok"] is True, res
    assert await cw.db["waitlistentries"].count_documents({"classSectionId": sec["_id"]}) == 1  # không bị rút
    assert await cw.notices(waiting.user_id, "waitlist.skipped") == []
    assert (await cw.doc(sec))["enrolledCount"] == 0  # chỗ của SV đã trả
    assert await invariant_ok(cw.db, cw.semester_id) == []
    await cw.sweep_all(sec, at=32)
    [n] = await cw.notices(waiting.user_id)
    assert n["title"] == f"Lớp {sec['code']} bạn đang chờ đã bị hủy" and "Giảng viên không thể giảng dạy" in n["body"]
    assert await cw.db["auditlogs"].count_documents({"action": "waitlist.leave", "targetId": sec["_id"]}) == 1
