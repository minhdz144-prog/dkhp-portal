"""LÕI ĐĂNG KÝ HỌC PHẦN — port 1:1 từ `scripts/check-enrollment.ts` (mục A, B, C, D, E1–E3, F1–F6, F8) + kiểm thử mới
cho rủi ro của bản Python (R2: driver chạy lại callback transaction).

E4 (Đồng bộ sĩ số) và F7 (PĐT tăng sĩ số → đôn) dùng service quản trị lớp học phần (vẫn là TS tới T6.05) → kiểm
xuyên 2 bên Python ↔ TS bằng `npm run db:check-seat-admin` (scripts/check-seat-admin.ts); port sang pytest ở T6.05.
"""

import asyncio
import time
from datetime import UTC, datetime
from typing import Any

from pymongo.errors import OperationFailure, PyMongoError

from app.services import enrollment_service as svc
from app.services.registration_board_service import get_registration_board
from tests.enrollment.conftest import HOUR, World


async def reg(w: World, sv: Any, section: Any, now: Any = None) -> dict[str, Any]:
    return await svc.register_class(w.db, sv.actor, str(section["_id"]), now or w.now)


async def cancel(w: World, sv: Any, section: Any, now: Any = None) -> dict[str, Any]:
    return await svc.cancel_enrollment(w.db, sv.actor, str(section["_id"]), now or w.now)


async def join(w: World, sv: Any, section: Any) -> dict[str, Any]:
    return await svc.join_waitlist(w.db, sv.actor, str(section["_id"]), w.now)


# ================================================================ A. Luật qua service


async def test_register_valid_creates_enrollment_and_audit(world: World) -> None:
    c = await world.course()
    s = await world.section(c, 2, 1, 3)
    sv = await world.student()
    r = await reg(world, sv, s)
    assert r["ok"] is True, r
    assert r["data"]["totalCredits"] == 3 and r["data"]["belowMinCredits"] is True  # 3 < 6: chỉ cảnh báo
    assert await world.count(s) == 1
    assert await world.db["auditlogs"].find_one({"action": "enrollment.register", "targetId": s["_id"]})
    assert await world.db["notifications"].find_one({"userId": sv.user_id, "type": "enrollment.registered"})


async def test_rules_through_service(world: World) -> None:
    base, adv, net, os_, db_ = (
        (await world.course() for _ in range(5))
        if False
        else (
            await world.course(),
            None,
            await world.course(),
            await world.course(),
            await world.course(credits=2),
        )
    )
    adv = await world.course(prerequisites=[{"courseId": base["_id"], "minScore": 4}])
    ai = await world.course(credits=4)
    c_base1 = await world.section(base, 2, 1, 3)
    c_base2 = await world.section(base, 4, 1, 3)
    c_adv = await world.section(adv, 5, 1, 3)
    c_net = await world.section(net, 2, 3, 5)  # trùng tiết 3 Thứ 2 với c_base1
    c_os = await world.section(os_, 3, 7, 9)
    c_db = await world.section(db_, 7, 1, 2)
    c_ai = await world.section(ai, 6, 7, 9)
    sv = await world.student()

    assert (await reg(world, sv, c_base1))["ok"] is True
    again = await reg(world, sv, c_base1)
    assert again["code"] == "ALREADY_ENROLLED" and await world.count(c_base1) == 1  # bấm lại: sĩ số giữ nguyên
    assert (await reg(world, sv, c_base2))["code"] == "DUPLICATE_COURSE"  # luật 5
    assert (await reg(world, sv, c_adv))["code"] == "PREREQUISITE_NOT_MET"  # luật 2: chưa có điểm
    await world.db["grades"].insert_one(
        {
            "studentId": sv.student_id,
            "courseId": base["_id"],
            "semesterId": world.semester_id,
            "credits": 3,
            "finalScore": 3.5,
        }
    )
    low = await reg(world, sv, c_adv)
    assert low["code"] == "PREREQUISITE_NOT_MET" and "điểm 3.5" in low["error"]  # 3.5 < 4
    clash = await reg(world, sv, c_net)
    assert clash["code"] == "SCHEDULE_CONFLICT" and "Thứ 2, tiết 3" in clash["error"]  # luật 3
    assert (await reg(world, sv, c_os))["ok"] and (await reg(world, sv, c_db))["ok"]  # 3 + 3 + 2 = 8 TC
    over = await reg(world, sv, c_ai)  # + 4 = 12 > 9
    assert over["code"] == "CREDIT_LIMIT_EXCEEDED" and "8 + 4 = 12" in over["error"]  # luật 4
    assert await world.count(c_ai) == 0  # bị chặn ở bước kiểm tra trước → không giữ chỗ oan


async def test_rule1_period_and_eligibility(world: World) -> None:
    c = await world.course()
    s = await world.section(c, 2, 9, 10)
    k22 = await world.student(cohort=2022)
    assert (await reg(world, k22, s))["code"] == "NOT_ELIGIBLE"  # khóa 2022 không thuộc đối tượng
    sv = await world.student()
    assert (await reg(world, sv, s, world.now - 2 * HOUR))["code"] == "PERIOD_NOT_OPEN"
    assert (await reg(world, sv, s, world.now + 3 * HOUR))["code"] == "PERIOD_CLOSED"


async def test_cancelled_missing_and_non_student(world: World) -> None:
    c = await world.course()
    s = await world.section(c, 6, 1, 2)
    await world.db["classsections"].update_one({"_id": s["_id"]}, {"$set": {"status": "cancelled"}})
    sv = await world.student()
    assert (await reg(world, sv, s))["code"] == "CLASS_NOT_AVAILABLE"
    fake = await svc.register_class(world.db, sv.actor, "65a1b2c3d4e5f6a7b8c9d0e1", world.now)
    assert fake["code"] == "NOT_FOUND"
    assert (await svc.register_class(world.db, sv.actor, "khong-phai-id", world.now))["code"] == "NOT_FOUND"
    admin = {**sv.actor, "role": "admin"}
    assert (await svc.register_class(world.db, admin, str(s["_id"]), world.now))["code"] == "FORBIDDEN"  # type: ignore[arg-type]


# ================================================================ B. Tranh chấp đồng thời


async def test_twenty_students_race_for_last_seat(world: World) -> None:
    c = await world.course()
    s = await world.section(c, 8, 1, 3, capacity=5)
    await world.db["classsections"].update_one({"_id": s["_id"]}, {"$set": {"enrolledCount": 4}})  # còn đúng 1 chỗ
    racers = await world.students(20)
    res = await asyncio.gather(*(reg(world, r, s) for r in racers))
    won = [r for r in res if r["ok"]]
    full = [r for r in res if not r["ok"] and r["code"] == "CLASS_FULL"]
    assert len(won) == 1 and len(full) == 19
    assert await world.count(s) == 5
    assert await world.db["enrollments"].count_documents({"classSectionId": s["_id"]}) == 1


async def test_one_student_two_tabs_cannot_exceed_credits(world: World) -> None:
    """Khóa theo SV ($inc enrollmentRevision) chặn write skew: 2 tab cùng lúc, mỗi tab hợp lệ riêng, cộng lại vượt."""
    sv = await world.student()
    a, b, x, y = await world.course(), await world.course(credits=2), await world.course(), await world.course()
    assert (await reg(world, sv, await world.section(a, 4, 1, 3)))["ok"]  # 3 TC
    assert (await reg(world, sv, await world.section(b, 7, 1, 2)))["ok"]  # 2 TC → 5
    sx, sy = await world.section(x, 2, 3, 5), await world.section(y, 3, 7, 9)
    tabs = await asyncio.gather(reg(world, sv, sx), reg(world, sv, sy))  # +3 +3 = 11 > 9
    assert sum(1 for t in tabs if t["ok"]) == 1, tabs
    enrolled = await world.db["enrollments"].find({"studentId": sv.student_id}).to_list()
    assert sum(e["credits"] for e in enrolled) == 8
    # E1. Tab bị luật chặn TRONG transaction (sau khi đã giữ chỗ) → chỗ đã giữ được trả lại
    loser = sx if not tabs[0]["ok"] else sy
    assert await world.count(loser) == await world.db["enrollments"].count_documents({"classSectionId": loser["_id"]})


async def test_five_clicks_same_time_idempotent(world: World) -> None:
    c = await world.course()
    s = await world.section(c, 5, 9, 10)
    sv = await world.student()
    clicks = await asyncio.gather(*(reg(world, sv, s) for _ in range(5)))
    assert await world.db["enrollments"].count_documents({"studentId": sv.student_id, "classSectionId": s["_id"]}) == 1
    assert await world.count(s) == 1
    assert sum(1 for r in clicks if not r["ok"] and r["code"] == "ALREADY_ENROLLED") == 4


# ================================================================ C. Hủy đăng ký


async def test_cancel_flow(world: World) -> None:
    c = await world.course()
    s = await world.section(c, 3, 1, 2)
    sv = await world.student()
    assert (await reg(world, sv, s))["ok"]
    c1 = await cancel(world, sv, s)
    assert c1["ok"] is True and c1["data"]["totalCredits"] == 0
    assert await world.count(s) == 0 and not await world.enrolled_in(sv, s)
    assert await world.db["auditlogs"].find_one({"action": "enrollment.cancel", "targetId": s["_id"]})
    c2 = await cancel(world, sv, s)
    assert c2["code"] == "NOT_ENROLLED" and await world.count(s) == 0  # sĩ số không âm
    assert (await reg(world, sv, s))["ok"] is True  # đăng ký lại lớp vừa hủy — không vướng unique index
    late = await cancel(world, sv, s, world.now + 1.5 * HOUR)  # vẫn trong đợt nhưng quá hạn hủy
    assert late["code"] == "CANCEL_DEADLINE_PASSED"


# ================================================================ E. Giữ chỗ trước, transaction sau (T3.07)


async def test_two_hundred_students_fifty_seats(world: World) -> None:
    c = await world.course(credits=2)
    hot = await world.section(c, 8, 13, 15, capacity=50)
    crowd = await world.students(200)
    t0 = time.perf_counter()
    res = await asyncio.gather(*(reg(world, s, hot) for s in crowd))
    elapsed = time.perf_counter() - t0
    ok = sum(1 for r in res if r["ok"])
    full = sum(1 for r in res if not r["ok"] and r["code"] == "CLASS_FULL")
    real = await world.db["enrollments"].count_documents({"classSectionId": hot["_id"]})
    assert (ok, full, await world.count(hot), real) == (50, 150, 50, 50), [r for r in res if not r["ok"]][:3]
    assert elapsed < 60, f"{elapsed:.1f} s"  # thiết kế cũ (sĩ số trong transaction): 135 s
    print(f"\n  200 SV / 50 seats: {elapsed:.1f} s")  # chữ không dấu: console Windows (cp1252)

    # E3. 1 SV hủy + 10 SV đăng ký cùng lúc vào lớp ĐẦY → tối đa 1 người vào, sĩ số ≤ 50 = Enrollment
    leaver = crowd[next(i for i, r in enumerate(res) if r["ok"])]
    waiting = [crowd[i] for i, r in enumerate(res) if not r["ok"]][:10]
    leave, *rejoin = await asyncio.gather(cancel(world, leaver, hot), *(reg(world, s, hot) for s in waiting))
    assert leave["ok"] is True
    assert sum(1 for r in rejoin if r["ok"]) <= 1
    count = await world.count(hot)
    assert count <= 50 and count == await world.db["enrollments"].count_documents({"classSectionId": hot["_id"]})


async def test_transient_transaction_error_retry_is_idempotent(world: World, monkeypatch: Any) -> None:
    """R2: driver CHẠY LẠI callback khi gặp TransientTransactionError → không được nhân đôi Enrollment/AuditLog/
    thông báo/giữ chỗ (giữ chỗ + thông báo nằm NGOÀI callback)."""
    c = await world.course()
    s = await world.section(c, 4, 9, 10)
    sv = await world.student()
    real_load = svc.load_enrolled
    calls = {"n": 0}

    async def flaky(db: Any, student_id: Any, semester_id: Any, session: Any = None) -> Any:
        if session is not None and calls["n"] < 2:  # chỉ lỗi TRONG transaction, 2 lần đầu
            calls["n"] += 1
            raise OperationFailure("WriteConflict giả lập", 112, {"errorLabels": ["TransientTransactionError"]})
        return await real_load(db, student_id, semester_id, session=session)

    monkeypatch.setattr(svc, "load_enrolled", flaky)
    r = await reg(world, sv, s)
    assert r["ok"] is True and calls["n"] == 2  # đã chạy lại callback 2 lần
    assert await world.db["enrollments"].count_documents({"studentId": sv.student_id}) == 1
    assert await world.db["auditlogs"].count_documents({"action": "enrollment.register", "targetId": s["_id"]}) == 1
    assert await world.db["notifications"].count_documents({"userId": sv.user_id}) == 1
    assert await world.count(s) == 1


async def test_rule_violation_inside_transaction_releases_seat(world: World, monkeypatch: Any) -> None:
    """Vi phạm chỉ phát hiện TRONG transaction (dữ liệu đổi sau bước kiểm tra trước) → trả chỗ, bất biến giữ."""
    c = await world.course()
    s = await world.section(c, 6, 9, 10)
    sv = await world.student()
    real_load = svc.load_enrolled
    clash = {
        "classSectionId": "x",
        "classCode": "ZZE-TRUNG",
        "courseId": "y",
        "courseName": "Trùng",
        "credits": 1,
        "schedule": [{"dayOfWeek": 6, "startPeriod": 9, "endPeriod": 10, "weeks": list(range(1, 16))}],
    }

    async def with_clash(db: Any, student_id: Any, semester_id: Any, session: Any = None) -> Any:
        rows = await real_load(db, student_id, semester_id, session=session)
        return [*rows, clash] if session is not None else rows

    monkeypatch.setattr(svc, "load_enrolled", with_clash)
    r = await reg(world, sv, s)
    assert r["code"] == "SCHEDULE_CONFLICT"
    assert await world.count(s) == 0 and not await world.enrolled_in(sv, s)


async def test_seat_ops_bump_updated_at(world: World) -> None:
    """Giữ chỗ / trả chỗ PHẢI cập nhật `updatedAt` của lớp (như `timestamps` của Mongoose).

    "Đồng bộ sĩ số" (TS, T6.05 mới chuyển) chỉ hạ sĩ số lớp đã YÊN ≥ 5 phút theo `updatedAt`. Thiếu bước này,
    lớp đang có người giữ chỗ trông như "yên" → bị hạ sĩ số giữa chừng → vượt sĩ số (phát hiện bởi review T6.03).
    Kiểm xuyên 2 bên: `npm run db:check-seat-admin`.
    """
    c = await world.course()
    s = await world.section(c, 7, 9, 10)
    old = datetime(2026, 1, 1, tzinfo=UTC)
    await world.db["classsections"].update_one({"_id": s["_id"]}, {"$set": {"updatedAt": old}})
    assert await svc.reserve_seat(world.db, s["_id"]) is not None
    after_reserve = (await world.db["classsections"].find_one({"_id": s["_id"]}) or {})["updatedAt"]
    assert after_reserve > old
    await world.db["classsections"].update_one({"_id": s["_id"]}, {"$set": {"updatedAt": old}})
    await svc.release_seat(world.db, s["_id"], "test")
    assert (await world.db["classsections"].find_one({"_id": s["_id"]}) or {})["updatedAt"] > old


async def test_unknown_commit_outcome_keeps_seat_if_committed(world: World, monkeypatch: Any) -> None:
    """Lỗi KHÔNG RÕ sau khi transaction đã ghi thật (vd. mất kết nối đúng lúc nhận kết quả commit) → GIỮ chỗ
    (có Enrollment). Trả chỗ mù ở đây = sĩ số < số đăng ký = người sau vào được → vượt sĩ số."""
    c = await world.course()
    s = await world.section(c, 8, 11, 12)
    sv = await world.student()
    real_tx = svc.with_transaction

    async def commit_then_fail(fn: Any) -> Any:
        await real_tx(fn)  # transaction ghi THẬT
        raise PyMongoError("mất kết nối giả lập sau commit")

    monkeypatch.setattr(svc, "with_transaction", commit_then_fail)
    r = await reg(world, sv, s)
    assert r["ok"] is False and r["code"] is None  # "Hệ thống đang bận…" — người dùng tải lại sẽ thấy đã đăng ký
    assert await world.enrolled_in(sv, s)
    assert await world.count(s) == 1  # bất biến: count(Enrollment) = 1 ≤ enrolledCount = 1


async def test_unknown_error_before_commit_releases_seat(world: World, monkeypatch: Any) -> None:
    """Lỗi không rõ mà transaction CHƯA ghi gì → kiểm DB thấy không có Enrollment → trả chỗ (không rò chỗ)."""
    c = await world.course()
    s = await world.section(c, 8, 13, 14)
    sv = await world.student()

    async def fail_before(_fn: Any) -> Any:
        raise PyMongoError("lỗi giả lập trước khi ghi")

    monkeypatch.setattr(svc, "with_transaction", fail_before)
    r = await reg(world, sv, s)
    assert r["ok"] is False
    assert not await world.enrolled_in(sv, s) and await world.count(s) == 0


# ================================================================ F. Danh sách chờ (T5.05)


async def test_waitlist_join_fairness_and_promotion(world: World) -> None:
    a, b = await world.course(), await world.course()
    c_w = await world.section(a, 2, 10, 12, capacity=2)
    c_clash = await world.section(b, 2, 10, 12)  # trùng giờ c_w
    c_roomy = await world.section(a, 5, 10, 12)  # lớp còn chỗ của cùng học phần
    w = await world.students(7)
    assert (await reg(world, w[0], c_w))["ok"] and (await reg(world, w[1], c_w))["ok"]
    assert (await reg(world, w[2], c_w))["code"] == "CLASS_FULL"  # đầy, chưa ai chờ
    j2, j3 = await join(world, w[2], c_w), await join(world, w[3], c_w)
    assert j2["data"]["position"] == 1 and j3["data"]["position"] == 2  # theo thứ tự đến
    assert (await join(world, w[2], c_w))["code"] == "ALREADY_WAITING"
    assert (await join(world, w[4], c_roomy))["code"] == "CLASS_NOT_FULL"

    # F2. công bằng: người ngoài không chen hàng
    sniper = await reg(world, w[4], c_w)
    assert sniper["code"] == "CLASS_FULL" and "danh sách chờ" in sniper["error"]

    # F3. hủy → CHUYỂN chỗ cho người đầu hàng (không trả chỗ)
    assert (await cancel(world, w[0], c_w))["ok"]
    assert await world.enrolled_in(w[2], c_w) and await world.count(c_w) == 2
    assert await world.position(w[2], c_w) == 0 and await world.position(w[3], c_w) == 1
    promo = await world.db["auditlogs"].find_one({"action": "enrollment.promote", "targetId": c_w["_id"]})
    assert promo is not None and promo["actorRole"] == "system"
    assert await world.db["notifications"].find_one({"userId": w[2].user_id, "type": "enrollment.promoted"})

    # F4. người đầu hàng nay vi phạm luật (trùng lịch) → bỏ qua + báo lý do, người kế được đôn
    assert (await reg(world, w[3], c_clash))["ok"]
    await join(world, w[5], c_w)
    await cancel(world, w[1], c_w)
    assert not await world.enrolled_in(w[3], c_w) and await world.enrolled_in(w[5], c_w)
    assert await world.count(c_w) == 2
    assert await world.db["notifications"].find_one({"userId": w[3].user_id, "type": "waitlist.skipped"})

    # F5. rời hàng chờ
    assert (await join(world, w[4], c_w))["ok"]
    assert (await svc.leave_waitlist(world.db, w[4].actor, str(c_w["_id"])))["ok"]
    assert await world.position(w[4], c_w) == 0
    assert (await svc.leave_waitlist(world.db, w[4].actor, str(c_w["_id"])))["code"] == "NOT_WAITING"


async def test_parallel_cancels_promote_queue_heads_no_outsider(world: World) -> None:
    """F6: lớp 10 chỗ đầy, 15 người chờ; 10 người hủy SONG SONG + 5 người ngoài bấm liên tục
    → đúng 10 người ĐẦU hàng được đôn, không người ngoài nào lọt, bất biến giữ."""
    c = await world.course(credits=2)
    big = await world.section(c, 3, 10, 12, capacity=10)
    holders, queue, outsiders = await world.students(10), await world.students(15), await world.students(5)
    assert all(r["ok"] for r in await asyncio.gather(*(reg(world, h, big) for h in holders)))
    for q in queue:  # tuần tự → thứ tự hàng xác định
        assert (await join(world, q, big))["ok"]
    stop = asyncio.Event()

    async def sniper(o: Any) -> dict[str, Any]:
        last = await reg(world, o, big)
        while not last["ok"] and not stop.is_set():
            await asyncio.sleep(0.02)
            last = await reg(world, o, big)
        return last

    async def cancels() -> None:
        await asyncio.gather(*(cancel(world, h, big) for h in holders))
        stop.set()

    _, outside = await asyncio.gather(cancels(), asyncio.gather(*(sniper(o) for o in outsiders)))
    flags = [await world.enrolled_in(q, big) for q in queue]
    assert flags[:10] == [True] * 10 and not any(flags[10:]), flags
    assert await world.position(queue[10], big) == 1 and await world.position(queue[14], big) == 5
    assert not any(r["ok"] for r in outside)
    real = await world.db["enrollments"].count_documents({"classSectionId": big["_id"]})
    assert real == 10 and await world.count(big) == 10


async def test_stuck_free_seat_goes_to_queue_not_outsider(world: World) -> None:
    """F8: chỗ trống "kẹt" (ghi thẳng DB, bỏ qua service) mà còn người chờ → người ngoài bị từ chối,
    người chờ được đôn ngay."""
    c = await world.course(credits=2)
    s = await world.section(c, 4, 10, 12, capacity=1)
    holder, waiter, outsider = await world.students(3)
    assert (await reg(world, holder, s))["ok"]
    assert (await join(world, waiter, s))["ok"]
    await world.db["classsections"].update_one({"_id": s["_id"]}, {"$inc": {"capacity": 1}})
    sneak = await reg(world, outsider, s)
    assert sneak["ok"] is False
    assert await world.enrolled_in(waiter, s) and not await world.enrolled_in(outsider, s)


# ================================================================ D. Dữ liệu màn hình đăng ký


async def test_registration_board(world: World) -> None:
    base = await world.course()
    adv = await world.course(prerequisites=[{"courseId": base["_id"], "minScore": 4}])
    s_base = await world.section(base, 2, 13, 14)
    await world.section(adv, 5, 13, 14)
    cancelled = await world.section(adv, 6, 13, 14)
    await world.db["classsections"].update_one({"_id": cancelled["_id"]}, {"$set": {"status": "cancelled"}})
    sv = await world.student()
    await world.db["grades"].insert_one(
        {
            "studentId": sv.student_id,
            "courseId": base["_id"],
            "semesterId": world.semester_id,
            "credits": 3,
            "finalScore": 3.5,
        }
    )
    assert (await reg(world, sv, s_base))["ok"]

    board = await get_registration_board(world.db, sv.actor, world.now)
    assert board is not None
    assert board["period"]["kind"] == "open" and board["period"]["canCancel"] is True
    enrolled = await world.db["enrollments"].count_documents({"studentId": sv.student_id})
    assert len(board["enrolledSectionIds"]) == enrolled
    codes = {x["code"] for c in board["courses"] for x in c["sections"]}
    assert cancelled["code"] not in codes  # không liệt kê lớp đã hủy
    assert board["prerequisiteScores"][str(base["_id"])] == 3.5  # để xem trước luật 2 ở trình duyệt
    assert board["serverNow"].endswith("Z") and len(board["serverNow"]) == 24  # định dạng toISOString() của JS

    k22 = await world.student(cohort=2022)
    assert (await get_registration_board(world.db, k22.actor, world.now) or {})["period"]["kind"] == "not-eligible"
    early = await get_registration_board(world.db, sv.actor, world.now - 2 * HOUR)
    assert early is not None and early["period"]["kind"] == "upcoming"
    lecturer = {**sv.actor, "role": "lecturer"}
    assert await get_registration_board(world.db, lecturer, world.now) is None  # type: ignore[arg-type]


async def test_notifications_follow_outcome(world: World) -> None:
    """Chuyển từ `scripts/check-notifications.ts` mục B (T6.05): chỉ thao tác THÀNH CÔNG mới tạo thông báo."""
    c = await world.course()
    s = await world.section(c, 6, 13, 15)
    sv = await world.student()
    assert (await reg(world, sv, s))["ok"]
    note = await world.db["notifications"].find_one({"userId": sv.user_id, "type": "enrollment.registered"})
    assert note is not None and note["href"] == "/sinh-vien/thoi-khoa-bieu"
    before = await world.db["notifications"].count_documents({"userId": sv.user_id})
    again = await reg(world, sv, s)
    assert again["ok"] is False  # đăng ký trùng → thất bại → KHÔNG thêm thông báo
    assert await world.db["notifications"].count_documents({"userId": sv.user_id}) == before
    cancel = await svc.cancel_enrollment(world.db, sv.actor, str(s["_id"]), world.now)
    assert cancel["ok"]
    assert await world.db["notifications"].find_one({"userId": sv.user_id, "type": "enrollment.cancelled"})
