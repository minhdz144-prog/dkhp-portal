"""HỦY LỚP HỌC PHẦN (Gđ 13, T13.01) — `plans/261127-1640-huy-lop-hoc-phan/phase-01-backend-huy-lop.md`.

Ma trận viết TRƯỚC khi có code (TDD):
- G — điều kiện của lệnh 1 (cửa sổ thời gian quanh đợt, học kỳ đã bắt đầu, điểm, phân bổ, xác nhận, lý do);
- H — luồng: lệnh 1 đổi trạng thái → lặp lệnh 2 tới khi xong; thông báo / nhật ký đúng 1 lần, lý do ĐÃ LƯU;
  chặn sửa / xóa / nhập điểm / mở đợt khi còn lớp hủy dở; danh sách lọc; bảng điều khiển;
- C — đồng thời: 2 người dọn cùng lúc, lượt đăng ký dở dang (giữ chỗ trước khi hủy), rò chỗ tự hồi phục, hàng loạt 2
  pha;
- R — hồi quy: lớp đã hủy không đăng ký / vào hàng chờ được.
Bất biến kiểm ở cuối mỗi ca: count(Enrollment) ≤ enrolledCount ≤ capacity.
"""

import asyncio
from typing import Any

import pytest
from bson import ObjectId

from app.core.db import Doc
from app.domain.datetime_vn import format_datetime_vn, to_datetime_input_vn
from app.schemas.admin import ClassSectionInput, GradeSheetInput, RegistrationPeriodInput
from app.schemas.auth import CurrentUser
from app.schemas.common import iso_js
from app.services import class_cancel_service as cc
from app.services import (
    class_section_service,
    dashboard_service,
    grade_service,
    registration_period_service,
    timetable_service,
)
from app.services.class_cancel_common import CLOSED_MARGIN, REASON_LABEL, pending_cancellations
from app.services.class_section_service import RECONCILE_QUIET
from app.services.enrollment_service import release_seat, reserve_seat
from tests.support.auth import Api
from tests.support.class_cancel import CancelWorld, cw, invariant_ok

__all__ = ["cw"]


def lecturer_actor(lec: Doc) -> CurrentUser:
    return {"id": str(lec["userId"]), "name": lec["fullName"], "username": lec["lecturerCode"], "role": "lecturer"}


async def enrolled(w: CancelWorld, sec: Doc) -> int:
    return await w.db["enrollments"].count_documents({"classSectionId": sec["_id"]})


async def waiting(w: CancelWorld, sec: Doc) -> int:
    return await w.db["waitlistentries"].count_documents({"classSectionId": sec["_id"]})


# ---------------------------------------------------------------- G: điều kiện của lệnh 1


def test_margins_match_reconcile_quiet() -> None:
    """Biên "đã đóng ≥ 5′" và "tự hồi phục sau 5′" dùng CÙNG độ dài với "Đồng bộ sĩ số" (> 120 s thử lại của
    transaction) — khai báo ở module không import được class_section_service (vòng import) nên chốt bằng test."""
    assert CLOSED_MARGIN == RECONCILE_QUIET
    assert set(REASON_LABEL) == {"below_min", "lecturer_unavailable", "room_unavailable", "other"}


@pytest.mark.parametrize(
    ("label", "start", "end", "deadline", "from_minute"),
    [
        ("đang mở", -10, 30, None, 35),
        ("vừa đóng chưa đủ 5 phút", -60, -3, None, 2),
        ("còn hạn hủy sau giờ đóng", -60, -30, 10, 15),
        ("sắp mở trong 15 phút", 10, 100, None, 105),
    ],
)
async def test_g1_period_window_blocks_cancel(
    cw: CancelWorld, label: str, start: float, end: float, deadline: float | None, from_minute: float
) -> None:
    name = f"Đợt chặn ({label})"
    await cw.period(start, end, cancel_deadline=deadline, name=name)
    sec = await cw.section(await cw.course())
    res = await cw.cancel(sec)
    assert res["ok"] is False and res["code"] == "PERIOD_OPEN", res
    assert name in res["error"] and f"hủy lớp được từ {format_datetime_vn(cw.at(from_minute))}" in res["error"], res
    assert (await cw.doc(sec))["status"] == "open"
    window = await cc.cancel_window(cw.db, await cw.semester(), cw.at(0))
    assert window["allowed"] is False and window["code"] == "PERIOD_OPEN"
    assert window["fromAt"] == iso_js(cw.at(from_minute))


async def test_g2_closed_five_minutes_and_next_period_later_is_allowed(cw: CancelWorld) -> None:
    await cw.period(-30, -5, name="Đợt đóng đúng 5 phút trước")  # biên: now = đóng + 5′ → được
    await cw.period(20, 200, name="Đợt điều chỉnh mở sau 20 phút")  # mở sau > 15′ → không chặn
    window = await cc.cancel_window(cw.db, await cw.semester(), cw.at(0))
    assert window == {"allowed": True}
    sec = await cw.section(await cw.course())
    res = await cw.cancel(sec, confirm="")
    assert res["ok"] is True, res
    assert (await cw.doc(sec))["status"] == "cancelled"


async def test_g3_semester_already_started(cw: CancelWorld) -> None:
    await cw.db["semesters"].update_one({"_id": cw.semester_id}, {"$set": {"startDate": cw.at(-1)}})
    sec = await cw.section(await cw.course())
    res = await cw.cancel(sec)
    assert res["ok"] is False and res["code"] == "SEMESTER_STARTED", res
    window = await cc.cancel_window(cw.db, await cw.semester(), cw.at(0))
    assert window["allowed"] is False and window["code"] == "SEMESTER_STARTED"


async def test_g4_grades_block_only_when_not_empty(cw: CancelWorld) -> None:
    c = await cw.course()
    graded, empty = await cw.section(c), await cw.section(c, 3)
    base = {"courseId": c["_id"], "semesterId": cw.semester_id, "midterm": None, "final": None, "finalScore": None}
    await cw.db["grades"].insert_one(
        {**base, "studentId": ObjectId(), "classSectionId": graded["_id"], "attendance": 8}
    )
    await cw.db["grades"].insert_one(
        {**base, "studentId": ObjectId(), "classSectionId": empty["_id"], "attendance": None}
    )
    res = await cw.cancel(graded)
    assert res["ok"] is False and res["code"] == "HAS_GRADES", res
    assert (await cw.cancel(empty))["ok"] is True  # điểm rỗng (GV lưu rồi xóa) không chặn


async def test_g4_held_allocation_seat_blocks(cw: CancelWorld) -> None:
    sec = await cw.section(await cw.course())
    fake = {
        "runId": ObjectId(),
        "apply": {"status": "pending", "sections": [{"sectionId": str(sec["_id"]), "outcome": None}]},
    }
    rid = (await cw.db["allocationresults"].insert_one(fake)).inserted_id
    try:
        res = await cw.cancel(sec)
        assert res["ok"] is False and res["code"] == "RUN_APPLYING", res
    finally:
        await cw.db["allocationresults"].delete_one({"_id": rid})


async def test_g4_unfinished_preference_period_blocks(cw: CancelWorld) -> None:
    sec = await cw.section(await cw.course())
    pid = (
        await cw.db["preferenceperiods"].insert_one({"semesterId": cw.semester_id, "name": "ZZH nguyện vọng"})
    ).inserted_id
    try:
        res = await cw.cancel(sec)
        assert res["ok"] is False and res["code"] == "PREFERENCE_ACTIVE", res
    finally:
        await cw.db["preferenceperiods"].delete_one({"_id": pid})


async def test_g5_confirmations(cw: CancelWorld) -> None:
    c = await cw.course()
    sec = await cw.section(c, capacity=40, min_to_open=1)
    [sv] = await cw.students(1)
    await cw.register(sv, sec)
    assert (await cw.cancel(sec, "below_min"))["code"] == "NOT_BELOW_MIN"  # 1 SV ≥ tối thiểu 1
    stale = await cw.cancel(sec, expected=0)
    assert stale["code"] == "PREVIEW_STALE" and "tải lại" in stale["error"], stale
    assert (await cw.cancel(sec, confirm=""))["code"] == "CONFIRM_MISMATCH"
    assert (await cw.cancel(sec, confirm="ZZX9999-01"))["code"] == "CONFIRM_MISMATCH"
    assert (await cw.doc(sec))["status"] == "open"
    lone = await cw.section(c, 3, min_to_open=15)
    assert (await cw.cancel(lone, "below_min", confirm=""))["ok"] is True  # lớp 0 SV không cần gõ mã


async def test_g6_cancel_routes_are_in_rbac_sweep() -> None:
    from tests.test_rbac_sweep import ROUTES

    paths = {(m, p) for m, p, _ in ROUTES}
    assert ("POST", "/admin/class-sections/{section_id}/cancel") in paths
    assert ("POST", "/admin/class-sections/{section_id}/cancel/continue") in paths
    assert ("GET", "/admin/class-sections/cancel-window") in paths


async def test_g7_invalid_body_is_422_and_class_stays_open(cw: CancelWorld, admin: Api) -> None:
    sec = await cw.section(await cw.course())
    url = f"/admin/class-sections/{sec['_id']}/cancel"
    base = {"reason": "other", "note": "", "confirmCode": "", "expectedEnrolled": 0}
    for body in (base, {**base, "note": "a‮b ghi chú"}, {**base, "reason": "xyz", "note": "hợp lệ"}):
        res = await admin.raw("POST", url, body)
        assert res.status_code == 422 and res.json()["code"] == "VALIDATION", (body, res.text)
    assert (await cw.doc(sec))["status"] == "open"


# ---------------------------------------------------------------- H: luồng


async def test_h1_full_class_with_waitlist(cw: CancelWorld) -> None:
    lec = await cw.lecturer()
    sec = await cw.section(await cw.course(), capacity=2, min_to_open=2, lecturer=lec)
    a, b, wait = await cw.students(3)
    await cw.register(a, sec)
    await cw.register(b, sec)
    await cw.wait(wait, sec)

    res = await cw.cancel(sec, "room_unavailable")
    assert res == {"ok": True, "data": {"classCode": sec["code"], "enrolledAt": 2}}, res
    d = await cw.doc(sec)
    assert d["status"] == "cancelled" and d["enrolledCount"] == 2  # lệnh 1 KHÔNG dọn
    c = d["cancellation"]
    assert (c["reason"], c["enrolledAt"], c["capacity"], c["minToOpen"], c["byUsername"]) == (
        "room_unavailable",
        2,
        2,
        2,
        "zzh-pdt",
    )

    removed = waiting_removed = 0
    for _ in range(10):
        step = await cw.sweep(sec, at=1)
        removed += step["removed"]
        waiting_removed += step["waitingRemoved"]
        if step["done"]:
            break
    assert step["done"] is True and step["busy"] is False, step
    assert (removed, waiting_removed, step["remaining"], step["waiting"], step["heldSeats"]) == (2, 1, 0, 0, 0)
    assert (await cw.doc(sec))["enrolledCount"] == 0 and await enrolled(cw, sec) == 0 and await waiting(cw, sec) == 0

    assert len(await cw.audits("admin.cancel_class", sec)) == 1
    logs = await cw.audits("enrollment.cancel", sec)
    assert len(logs) == 2 and all(x["actorRole"] == "admin" and x["metadata"]["by"] == "class.cancel" for x in logs)
    assert len(await cw.audits("waitlist.leave", sec)) == 1
    for sv in (a, b):
        [n] = await cw.notices(sv.user_id)
        assert n["title"] == f"Lớp {sec['code']} đã bị hủy"
    [n] = await cw.notices(wait.user_id)
    assert n["title"] == f"Lớp {sec['code']} bạn đang chờ đã bị hủy"
    [n] = await cw.notices(lec["userId"])
    assert n["title"] == f"Lớp {sec['code']} bạn phụ trách đã bị hủy" and n["href"] == "/giang-vien/lop-hoc-phan"
    assert "2 sinh viên" in n["body"]
    assert await invariant_ok(cw.db, cw.semester_id) == []


async def test_h2_notice_body_order_alternatives_and_next_period(cw: CancelWorld) -> None:
    c = await cw.course()
    sec = await cw.section(c, 2, 1, 3)
    full = await cw.section(c, 3, 1, 3, capacity=1)
    await cw.db["classsections"].update_one({"_id": full["_id"]}, {"$set": {"enrolledCount": 1}})
    gone = await cw.section(c, 4, 1, 3)
    await cw.db["classsections"].update_one({"_id": gone["_id"]}, {"$set": {"status": "cancelled"}})
    alt10 = await cw.section(c, 5, 1, 3, capacity=10)
    alt30 = await cw.section(c, 6, 4, 6, capacity=30)
    alt20 = await cw.section(c, 7, 7, 9, capacity=20)
    alt5 = await cw.section(c, 8, 1, 2, capacity=5)
    await cw.period(-120, -60, name="Đợt khóa 2023", cohorts=[2023])
    [inside] = await cw.students(1)
    [outside] = await cw.students(1, cohort=2023)
    await cw.register(inside, sec)
    await cw.register(outside, sec)
    await cw.period(30, 300, name="Đợt điều chỉnh", cohorts=[2024])

    assert (await cw.cancel(sec, "other", "Thiếu phòng máy"))["ok"] is True
    await cw.sweep_all(sec)

    [n] = await cw.notices(inside.user_id)
    body = n["body"]
    assert body.startswith(f"{c['code']} {c['name']}."), body
    alts = (
        f"Lớp khác còn chỗ: {alt30['code']} (Thứ 6 tiết 4–6, còn 30 chỗ); "
        f"{alt20['code']} (Thứ 7 tiết 7–9, còn 20 chỗ); {alt10['code']} (Thứ 5 tiết 1–3, còn 10 chỗ)."
    )
    assert alts in body, body
    for code in (alt5["code"], full["code"], gone["code"]):
        assert code not in body
    nxt = f"Đợt «Đợt điều chỉnh» mở lúc {format_datetime_vn(cw.at(30))}."
    assert nxt in body and "Lý do: Lý do khác." in body
    assert body.endswith("Ghi chú của PĐT: «Thiếu phòng máy»"), body
    assert body.index("Lớp khác còn chỗ") < body.index("Đợt «") < body.index("Lý do:") < body.index("Ghi chú")
    assert n["href"] == "/sinh-vien/dang-ky-hoc-phan"

    [m] = await cw.notices(outside.user_id)
    assert "PĐT sẽ thông báo đợt đăng ký điều chỉnh." in m["body"] and "Đợt «Đợt điều chỉnh»" not in m["body"]


async def test_h2_no_alternative_sentence(cw: CancelWorld) -> None:
    sec = await cw.section(await cw.course())
    [sv] = await cw.students(1)
    await cw.register(sv, sec)
    assert (await cw.cancel(sec, "lecturer_unavailable"))["ok"] is True
    await cw.sweep_all(sec)
    [n] = await cw.notices(sv.user_id)
    assert "Hiện chưa có lớp khác còn chỗ." in n["body"] and "Lý do: Giảng viên không thể giảng dạy." in n["body"]
    assert "Ghi chú" not in n["body"]


async def test_h3_repeat_calls_are_idempotent(cw: CancelWorld) -> None:
    sec = await cw.section(await cw.course())
    [sv] = await cw.students(1)
    await cw.register(sv, sec)
    assert (await cw.cancel(sec))["ok"] is True
    await cw.sweep_all(sec)
    again = await cw.sweep(sec, at=2)
    assert again["done"] is True and again["removed"] == 0
    assert len(await cw.notices(sv.user_id)) == 1
    twice = await cw.cancel(sec, expected=0)
    assert twice["ok"] is False and twice["code"] == "ALREADY_CANCELLED", twice
    assert REASON_LABEL["room_unavailable"] in twice["error"]
    assert len(await cw.audits("admin.cancel_class", sec)) == 1


async def test_h3_not_cancelled_cannot_continue(cw: CancelWorld) -> None:
    sec = await cw.section(await cw.course())
    res = await cc.continue_cancel(cw.db, str(sec["_id"]), cw.admin, cw.at(0))
    assert res["ok"] is False and res["code"] == "NOT_CANCELLED"
    missing = await cc.continue_cancel(cw.db, str(ObjectId()), cw.admin, cw.at(0))
    assert missing["ok"] is False and missing["code"] == "NOT_FOUND"


async def test_h4_lecturer_view_and_student_not_stuck(cw: CancelWorld) -> None:
    lec = await cw.lecturer()
    c = await cw.course()
    keep = await cw.section(c, 3, lecturer=lec)
    sec = await cw.section(c, 2, lecturer=lec)  # mã -02 > -01 nhưng phải xếp CUỐI vì bị hủy
    first = await cw.section(await cw.course(), 4, lecturer=lec)
    [sv] = await cw.students(1)
    await cw.register(sv, sec)
    assert (await cw.cancel(sec))["ok"] is True
    await cw.sweep_all(sec)

    listing = await grade_service.list_lecturer_sections(cw.db, lecturer_actor(lec))
    codes = [r["code"] for r in listing["items"]]
    assert codes[-1] == sec["code"] and set(codes[:-1]) == {keep["code"], first["code"]}, codes
    assert listing["items"][-1]["cancelled"] is True
    assert all("cancelled" not in r for r in listing["items"][:-1])  # khóa mới chỉ có ở lớp hủy (golden)
    tt = await timetable_service.get_lecturer_timetable(cw.db, lecturer_actor(lec), cw.at(0))
    assert tt is not None and sec["code"] not in str(tt)

    # SV không bị luật 5 (trùng học phần) giữ lại: đợt điều chỉnh mở → đăng ký lớp khác cùng học phần được
    await cw.period(30, 90)
    await cw.register(sv, keep, at=31)


async def test_h5_list_views_and_dashboard_keys(cw: CancelWorld) -> None:
    c = await cw.course()
    below = await cw.section(c, 2, min_to_open=15)
    await cw.db["classsections"].update_one({"_id": below["_id"]}, {"$set": {"enrolledCount": 0}})
    fine = await cw.section(c, 3, min_to_open=0)
    gone = await cw.section(c, 4, min_to_open=15)
    [sv] = await cw.students(1)
    await cw.register(sv, gone)
    assert (await cw.cancel(gone, "below_min", "Gộp lớp"))["ok"] is True  # chưa dọn → đang hủy dở

    async def rows(view: str) -> list[dict[str, Any]]:
        res = await class_section_service.list_class_sections(cw.db, cw.semester_id, "", 1, 50, view=view)
        return res["items"]

    every = {r["code"]: r for r in await rows("all")}
    assert set(every) == {below["code"], fine["code"], gone["code"]}
    for code in (below["code"], fine["code"]):
        assert "cancellation" not in every[code] and "pending" not in every[code]
    row = every[gone["code"]]
    assert row["status"] == "cancelled" and row["pending"] is True
    assert row["cancellation"]["reason"] == "below_min" and row["cancellation"]["note"] == "Gộp lớp"
    assert row["cancellation"]["reasonLabel"] == REASON_LABEL["below_min"]
    assert row["cancellation"]["byUsername"] == "zzh-pdt" and row["cancellation"]["at"] == iso_js(cw.at(0))
    assert [r["code"] for r in await rows("below_min")] == [below["code"]]
    assert [r["code"] for r in await rows("cancelled")] == [gone["code"]]

    dash = await dashboard_service.get_dashboard(cw.db)
    assert dash["pendingCancellations"] == [{"id": str(gone["_id"]), "code": gone["code"]}]
    assert await pending_cancellations(cw.db, cw.semester_id) == [{"id": str(gone["_id"]), "code": gone["code"]}]
    await cw.sweep_all(gone)
    assert (await rows("cancelled"))[0]["pending"] is False
    assert "pendingCancellations" not in await dashboard_service.get_dashboard(cw.db)

    logs = await dashboard_service.list_audit_logs(cw.db, "admin", 1, 20)
    mine = next(x for x in logs["items"] if x["action"] == "admin.cancel_class")
    assert REASON_LABEL["below_min"] in mine["summary"] and gone["code"] in mine["summary"]
    recent = [x["action"] for x in dash["recent"]]
    assert "admin.cancel_class" in recent


async def test_h6_cancelled_class_is_frozen(cw: CancelWorld) -> None:
    lec = await cw.lecturer()
    c = await cw.course()
    sec = await cw.section(c, capacity=1, lecturer=lec)
    a, wait = await cw.students(2)
    await cw.register(a, sec)
    await cw.wait(wait, sec)
    assert (await cw.cancel(sec))["ok"] is True  # chưa dọn: còn 1 SV + 1 chờ

    form = ClassSectionInput(
        semesterId=str(cw.semester_id),
        courseId=str(c["_id"]),
        code=sec["code"],
        lecturerId=str(lec["_id"]),
        capacity=5,
        minToOpen=0,
        schedule=[{"dayOfWeek": 2, "startPeriod": 1, "endPeriod": 3, "weeks": list(range(1, 16)), "room": ""}],  # type: ignore[list-item]
    )
    saved = await class_section_service.save_class_section(cw.db, str(sec["_id"]), form, cw.admin, cw.at(0))
    assert saved["ok"] is False and saved["code"] == "CLASS_CANCELLED", saved
    assert not await cw.db["enrollments"].find_one({"studentId": wait.student_id})  # không đôn ai
    assert (await cw.doc(sec))["capacity"] == 1

    await cw.sweep_all(sec)
    deleted = await class_section_service.delete_class_section(cw.db, str(sec["_id"]), cw.admin)
    assert deleted["ok"] is False and deleted["code"] == "CLASS_CANCELLED", deleted
    assert await cw.db["classsections"].find_one({"_id": sec["_id"]}) is not None

    gv = lecturer_actor(lec)
    graded = await grade_service.save_grades(cw.db, gv, str(sec["_id"]), GradeSheetInput(rows=[]))
    assert graded["ok"] is False and graded["code"] == "CLASS_CANCELLED", graded
    locked = await grade_service.lock_grades(cw.db, gv, str(sec["_id"]), cw.at(0))
    assert locked["ok"] is False and locked["code"] == "CLASS_CANCELLED", locked


async def test_h7_every_notice_uses_stored_reason(cw: CancelWorld, admin: Api) -> None:
    sec = await cw.section(await cw.course())
    svs = await cw.students(3)
    for sv in svs:
        await cw.register(sv, sec)
    assert (await cw.cancel(sec, "lecturer_unavailable", "GV nghỉ ốm"))["ok"] is True

    first = await cw.sweep(sec, budget=0.0)  # ngân sách 0 → đúng 1 bước / lượt
    assert first["done"] is False and first["removed"] == 1, first
    # gọi tiếp QUA HTTP kèm thân "lý do khác" (tab cũ / gọi lại) — lệnh 2 không nhận thân → bỏ qua
    res = await admin.call(
        "POST", f"/admin/class-sections/{sec['_id']}/cancel/continue", {"reason": "other", "note": "SAI"}
    )
    assert res["ok"] is True, res
    await cw.sweep_all(sec)

    for sv in svs:
        [n] = await cw.notices(sv.user_id)
        assert "Lý do: Giảng viên không thể giảng dạy." in n["body"] and "«GV nghỉ ốm»" in n["body"], n["body"]
        assert "SAI" not in n["body"]
    logs = await cw.audits("enrollment.cancel", sec)
    assert len(logs) == 3 and {x["metadata"]["reason"] for x in logs} == {"lecturer_unavailable"}


async def test_h9_pending_cancellation_blocks_opening_a_period(cw: CancelWorld) -> None:
    sec = await cw.section(await cw.course())
    [sv] = await cw.students(1)
    await cw.register(sv, sec)
    assert (await cw.cancel(sec))["ok"] is True

    def form(start: float, end: float) -> RegistrationPeriodInput:
        return RegistrationPeriodInput(
            semesterId=str(cw.semester_id),
            name="Đợt điều chỉnh kiểm thử",
            openAt=to_datetime_input_vn(cw.at(start)),
            closeAt=to_datetime_input_vn(cw.at(end)),
            cancelDeadline="",
            targetCohorts=[2024],
            targetMajorIds=[],
        )

    blocked = await registration_period_service.save_registration_period(cw.db, None, form(-1, 60), cw.admin, cw.at(0))
    assert blocked["ok"] is False and blocked["code"] == "CANCEL_PENDING", blocked
    assert sec["code"] in blocked["error"]
    soon = await registration_period_service.save_registration_period(cw.db, None, form(10, 60), cw.admin, cw.at(0))
    assert soon["code"] == "CANCEL_PENDING"  # mở trong 15′ cũng chặn
    # review M2(b): đã đóng đăng ký nhưng CÒN HẠN HỦY → SV vẫn hủy được (kéo theo đôn hàng chờ) → cũng chặn
    tail = form(-60, -1)
    tail.cancelDeadline = to_datetime_input_vn(cw.at(30))
    late = await registration_period_service.save_registration_period(cw.db, None, tail, cw.admin, cw.at(0))
    assert late["code"] == "CANCEL_PENDING", late
    later = await registration_period_service.save_registration_period(cw.db, None, form(600, 700), cw.admin, cw.at(0))
    assert later["ok"] is True, later  # đợt còn xa: lưu được (thẻ "đang hủy dở" nhắc PĐT dọn trước)
    await cw.sweep_all(sec)
    opened = await registration_period_service.save_registration_period(cw.db, None, form(-1, 60), cw.admin, cw.at(0))
    assert opened["ok"] is True, opened


# ---------------------------------------------------------------- C: đồng thời / sự cố


async def test_c0_two_admins_cancel_same_class_once(cw: CancelWorld, monkeypatch: pytest.MonkeyPatch) -> None:
    """2 PĐT cùng bấm: cả hai qua kiểm tra (đọc thấy `open`) rồi mới ghi — CAS `status: open` chỉ cho 1 người."""
    lec = await cw.lecturer()
    sec = await cw.section(await cw.course(), lecturer=lec)
    real = cc.held_section_ids
    arrived = 0
    both = asyncio.Event()

    async def barrier(db: Any) -> set[str]:
        nonlocal arrived
        arrived += 1
        if arrived >= 2:
            both.set()
        await asyncio.wait_for(both.wait(), 10)
        return await real(db)

    monkeypatch.setattr(cc, "held_section_ids", barrier)
    r1, r2 = await asyncio.gather(cw.cancel(sec, confirm=""), cw.cancel(sec, confirm=""))
    assert sorted([r1["ok"], r2["ok"]]) == [False, True], (r1, r2)
    loser = r1 if r1["ok"] is False else r2
    assert loser["code"] == "ALREADY_CANCELLED", loser
    assert len(await cw.audits("admin.cancel_class", sec)) == 1
    assert len(await cw.notices(lec["userId"])) == 1


async def test_c1_two_sweeps_at_once(cw: CancelWorld, monkeypatch: pytest.MonkeyPatch) -> None:
    sec = await cw.section(await cw.course())
    svs = await cw.students(2)
    for sv in svs:
        await cw.register(sv, sec)
    assert (await cw.cancel(sec))["ok"] is True
    real = cc._drop_enrollment  # pyright: ignore[reportPrivateUsage]

    async def slow(*args: Any, **kwargs: Any) -> int:
        await asyncio.sleep(0.4)  # người dọn thứ nhất giữ khóa đủ lâu để người thứ hai chắc chắn gặp khóa
        return await real(*args, **kwargs)

    monkeypatch.setattr(cc, "_drop_enrollment", slow)
    a, b = await asyncio.gather(cw.sweep(sec), cw.sweep(sec))
    assert sorted([a["busy"], b["busy"]]) == [False, True], (a, b)
    await cw.sweep_all(sec)
    for sv in svs:
        assert len(await cw.notices(sv.user_id)) == 1
    assert len(await cw.audits("enrollment.cancel", sec)) == 2
    assert (await cw.doc(sec))["enrolledCount"] == 0
    assert (await cw.doc(sec))["cancellation"].get("sweepLock") is None  # nhả khóa khi xong


async def test_c1_live_lease_blocks_and_expired_lease_is_taken_over(cw: CancelWorld) -> None:
    """Khóa thuê CÒN HẠN của người khác → lượt này KHÔNG xóa ai (chỉ báo `busy`); quá 90 s (tiến trình chết) → giành
    lại. Đột biến bỏ khóa: vẫn ĐÚNG nhờ xóa từng Enrollment nguyên tử, nhưng 2 người làm trùng việc → ca này đỏ."""
    sec = await cw.section(await cw.course())
    svs = await cw.students(2)
    for sv in svs:
        await cw.register(sv, sec)
    assert (await cw.cancel(sec))["ok"] is True
    lock = {"token": "nguoi-khac", "at": cw.at(0)}
    await cw.db["classsections"].update_one({"_id": sec["_id"]}, {"$set": {"cancellation.sweepLock": lock}})
    blocked = await cw.sweep(sec, at=1)  # khóa mới 60 s
    assert (blocked["busy"], blocked["removed"], blocked["done"]) == (True, 0, False), blocked
    assert await enrolled(cw, sec) == 2
    for sv in svs:
        assert await cw.notices(sv.user_id) == []
    assert (await cw.doc(sec))["cancellation"]["sweepLock"]["token"] == "nguoi-khac"  # không bị gỡ khóa của người khác
    taken = await cw.sweep_all(sec, at=2)  # 120 s > 90 s → khóa quá hạn
    assert taken["done"] is True and await enrolled(cw, sec) == 0


async def test_c2_in_flight_registration_writes_after_first_sweep(cw: CancelWorld) -> None:
    """Lượt đăng ký giữ chỗ TRƯỚC lệnh 1, ghi Enrollment SAU lượt dọn đầu (ảnh chụp transaction cũ thấy `open`).
    Sĩ số còn 1 chỗ giữ → CHƯA xong; lượt sau dọn nốt → xong."""
    sec = await cw.section(await cw.course())
    [sv] = await cw.students(1)
    assert await reserve_seat(cw.db, sec["_id"]) is not None  # lượt dở dang: đã giữ chỗ, chưa có Enrollment
    assert (await cw.cancel(sec))["ok"] is True
    first = await cw.sweep(sec, at=1)
    assert (first["done"], first["heldSeats"], first["healed"]) == (False, 1, False), first
    await cw.db["enrollments"].insert_one(  # transaction của lượt dở dang commit muộn
        {
            "studentId": sv.student_id,
            "classSectionId": sec["_id"],
            "semesterId": cw.semester_id,
            "courseId": sec["courseId"],
            "credits": 3,
        }
    )
    second = await cw.sweep(sec, at=2)
    assert second["done"] is True and second["removed"] == 1, second
    assert len(await cw.notices(sv.user_id)) == 1
    assert await invariant_ok(cw.db, cw.semester_id) == []


async def test_c3_in_flight_registration_gives_seat_back(cw: CancelWorld) -> None:
    sec = await cw.section(await cw.course())
    assert await reserve_seat(cw.db, sec["_id"]) is not None
    assert (await cw.cancel(sec))["ok"] is True
    assert (await cw.sweep(sec, at=1))["done"] is False
    await release_seat(cw.db, sec["_id"], "test")  # transaction của lượt đó thấy "cancelled" → trả chỗ
    assert (await cw.sweep(sec, at=2))["done"] is True


async def test_c6_leaked_seat_self_heals_after_five_minutes(cw: CancelWorld) -> None:
    sec = await cw.section(await cw.course())
    await cw.db["classsections"].update_one({"_id": sec["_id"]}, {"$set": {"enrolledCount": 1}})  # rò 1 chỗ
    assert (await cw.cancel(sec))["ok"] is True
    stamp = (await cw.doc(sec))["updatedAt"]
    for minute in (1, 3, 4.9):
        step = await cw.sweep(sec, at=minute)
        assert (step["done"], step["healed"], step["heldSeats"]) == (False, False, 1), (minute, step)
    assert (await cw.doc(sec))["updatedAt"] == stamp  # lượt không có gì để xóa KHÔNG chạm updatedAt
    healed = await cw.sweep(sec, at=5)
    assert (healed["done"], healed["healed"]) == (True, True), healed
    assert (await cw.doc(sec))["enrolledCount"] == 0


async def test_c11_bulk_two_phase_alternatives_skip_whole_batch(cw: CancelWorld) -> None:
    c = await cw.course()
    lone = await cw.section(c, 2, min_to_open=15)  # 0 SV
    busy = await cw.section(c, 3, min_to_open=15)  # 1 SV
    other = await cw.section(c, 4, min_to_open=0)  # lớp còn lại, không bị chọn
    [sv] = await cw.students(1)
    await cw.register(sv, busy)
    # PHA A: đổi trạng thái CẢ LÔ trước → PHA B: dọn
    assert (await cw.cancel(lone, "below_min"))["ok"] is True
    assert (await cw.cancel(busy, "below_min"))["ok"] is True
    await cw.sweep_all(lone)
    await cw.sweep_all(busy)
    [n] = await cw.notices(sv.user_id)
    assert other["code"] in n["body"] and lone["code"] not in n["body"], n["body"]


# ---------------------------------------------------------------- R: hồi quy


async def test_r1_cancelled_class_rejects_register_and_waitlist(cw: CancelWorld) -> None:
    from app.services.enrollment_service import join_waitlist, register_class

    sec = await cw.section(await cw.course())
    assert (await cw.cancel(sec, confirm=""))["ok"] is True
    [sv] = await cw.students(1)
    reg = await register_class(cw.db, sv.actor, str(sec["_id"]), cw.at(-90))
    assert reg["ok"] is False and reg["code"] == "CLASS_NOT_AVAILABLE", reg
    joined = await join_waitlist(cw.db, sv.actor, str(sec["_id"]), cw.at(-90))
    assert joined["ok"] is False and joined["code"] == "CLASS_NOT_AVAILABLE", joined
    assert (await cw.doc(sec))["enrolledCount"] == 0
