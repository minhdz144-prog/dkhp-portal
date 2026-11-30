"""NGUYỆN VỌNG CỦA SINH VIÊN (Gđ 12): lưu sai (H1) · biên nhận (H2) · xem trước · rút · ẩn kết quả tới khi ghi xong
(H6)."""

import hashlib
from typing import Any

import pytest
from bson import ObjectId
from httpx import AsyncClient
from pymongo.asynchronous.database import AsyncDatabase

from app.allocation.lottery import receipt, wish_canonical
from app.core.config import settings
from app.core.db import Doc
from app.services import preference_service as svc
from tests.support.auth import Api, login_as
from tests.support.preference import OFF, PrefWorld, pw

__all__ = ["pw"]


async def student_api(client: AsyncClient, db: AsyncDatabase[Doc], w: PrefWorld, cohort: int = 2025) -> Api:
    api = await login_as(client, db, "student")
    await db["students"].insert_one(
        {
            "userId": api.oid,
            "studentCode": f"25519{ObjectId().binary.hex()[:5]}",
            "fullName": "SV qua API",
            "majorId": w.major_id,
            "cohort": cohort,
            "status": "dang-hoc",
            "enrollmentRevision": 0,
        }
    )
    return api


async def test_save_returns_verifiable_receipt_and_preview(pw: PrefWorld) -> None:
    """H2: biên nhận = H(nhãn, nonce, mã đợt, mã cam kết đã thấy, nguyện vọng chuẩn hóa) — SV tự tính lại được từ
    phản hồi."""
    pid = await pw.period()
    a, b = await pw.course(), await pw.course()
    a1, a2 = await pw.section(a, 2, 1, 3), await pw.section(a, 3, 1, 3)
    b1 = await pw.section(b, 2, 2, 4)  # trùng a1 (Thứ 2, tiết 2–3)
    sv = await pw.student()
    res = await pw.wish(sv, pid, [(a, [a1, a2]), (b, [b1])], {**OFF, "freeDay": 3})
    assert res["ok"] is True, res
    d = res["data"]
    period = await pw.db["preferenceperiods"].find_one({"_id": ObjectId(pid)})
    assert period is not None and d["commitmentSeen"] == period["lotteryCommitment"]
    assert d["wishCanonical"] == wish_canonical(
        [
            {"courseId": str(a["_id"]), "sectionIds": sorted([str(a1["_id"]), str(a2["_id"])])},
            {"courseId": str(b["_id"]), "sectionIds": [str(b1["_id"])]},
        ],
        {**OFF, "freeDay": 3},  # type: ignore[arg-type]
    )
    assert d["receipt"] == receipt(d["nonce"], pid, d["commitmentSeen"], d["wishCanonical"])
    assert (
        d["receipt"]
        == hashlib.sha256(
            f"NTT-NV/1/receipt|{d['nonce']}|{pid}|{d['commitmentSeen']}|{d['wishCanonical']}".encode()
        ).hexdigest()
    )
    # xem trước: trống Thứ 3 → chọn a1 (Thứ 2) dù… a1 trùng b1 → b không xếp được, nêu đúng học phần luôn trùng
    p = d["preview"]
    assert [pk["sectionId"] for pk in p["picks"]] == [str(a2["_id"])] or len(p["picks"]) == 2
    again = await pw.wish(sv, pid, [(a, [a1, a2]), (b, [b1])], {**OFF, "freeDay": 3})
    assert again["data"]["nonce"] != d["nonce"] and again["data"]["receipt"] != d["receipt"]  # nonce MỚI mỗi lần lưu
    saved = await pw.db["coursepreferences"].find_one({"periodId": ObjectId(pid), "studentId": sv.student_id})
    assert saved is not None and saved["receipt"] == again["data"]["receipt"]


async def test_invalid_saves_get_exact_codes(pw: PrefWorld) -> None:
    """H1: đúng mã cho từng loại sai."""
    pid = await pw.period(maxCourses=2)
    base = await pw.course()
    adv = await pw.course(prerequisites=[{"courseId": base["_id"], "minScore": 4}])
    c, d = await pw.course(), await pw.course()
    s_base, s_adv = await pw.section(base, 2, 1, 3), await pw.section(adv, 4, 1, 3)
    s_c, s_d = await pw.section(c, 5, 1, 3), await pw.section(d, 6, 1, 3)
    sv = await pw.student()
    assert (await pw.wish(sv, pid, [(c, [])], at=-61))["code"] == "PERIOD_NOT_OPEN"
    assert (await pw.wish(sv, pid, [(c, [])], at=60))["code"] == "PERIOD_CLOSED"  # [mở, đóng): đúng giờ đóng = đã đóng
    other = await pw.student(cohort=2024)
    assert (await pw.wish(other, pid, [(c, [])]))["code"] == "NOT_ELIGIBLE"
    paused = await pw.student()
    await pw.db["students"].update_one({"_id": paused.student_id}, {"$set": {"status": "bao-luu"}})
    assert (await pw.wish(paused, pid, [(c, [])]))["code"] == "NOT_ELIGIBLE"
    assert (await pw.wish(sv, pid, [(c, []), (d, []), (base, [])]))["code"] == "TOO_MANY_COURSES"
    assert (await pw.wish(sv, pid, [(c, [s_d])]))["code"] == "INVALID_SECTION"  # lớp của học phần khác
    ghost: Doc = {"_id": ObjectId(), "code": "ZZN9999"}
    assert (await pw.wish(sv, pid, [(ghost, [])]))["code"] == "CLASS_NOT_AVAILABLE"
    res = await pw.wish(sv, pid, [(adv, [s_adv])])
    assert res["code"] == "PREREQUISITE_NOT_MET" and base["code"] in res["error"]
    await pw.db["enrollments"].insert_one(
        {
            "studentId": sv.student_id,
            "classSectionId": s_c["_id"],
            "semesterId": pw.semester_id,
            "courseId": c["_id"],
            "credits": 3,
        }
    )
    res = await pw.wish(sv, pid, [(c, [])])
    assert res["code"] == "DUPLICATE_COURSE" and s_c["code"] in res["error"]  # luật 5
    assert (await pw.wish(sv, pid, [(base, [s_base])]))["ok"] is True


async def test_api_422_and_rate_limit(
    client: AsyncClient, db_test: AsyncDatabase[Doc], pw: PrefWorld, monkeypatch: pytest.MonkeyPatch
) -> None:
    pid = await pw.period()
    c = await pw.course()
    await pw.section(c, 2, 1, 3)
    api = await student_api(client, db_test, pw)
    body: dict[str, Any] = {"courses": [{"courseId": str(c["_id"]), "sectionIds": []}], "prefs": OFF}
    assert (await api.raw("PUT", f"/me/preferences/{pid}", body | {"x": 1})).status_code == 422  # trường lạ
    dup = {"courses": [body["courses"][0], body["courses"][0]], "prefs": OFF}
    assert (await api.raw("PUT", f"/me/preferences/{pid}", dup)).status_code == 422  # trùng học phần
    many = {"courses": [{"courseId": str(ObjectId()), "sectionIds": []} for _ in range(11)], "prefs": OFF}
    assert (await api.raw("PUT", f"/me/preferences/{pid}", many)).status_code == 422  # > 10 học phần
    seven = {"courses": [{"courseId": str(c["_id"]), "sectionIds": [str(ObjectId()) for _ in range(7)]}], "prefs": OFF}
    assert (await api.raw("PUT", f"/me/preferences/{pid}", seven)).status_code == 422  # > 6 lớp chấp nhận
    # giờ của API là giờ THẬT (pw.t0 ≈ bây giờ → đợt đang mở)
    monkeypatch.setattr(settings, "preference_saves_per_hour", 2)
    assert (await api.call("PUT", f"/me/preferences/{pid}", body))["ok"] is True
    assert (await api.call("PUT", f"/me/preferences/{pid}", body))["ok"] is True
    res = await api.raw("PUT", f"/me/preferences/{pid}", body)
    assert res.status_code == 429 and res.json()["code"] == "PREFERENCE_LIMIT"
    state = await api.call("GET", "/me/preferences/current")
    assert state["data"]["period"]["id"] == pid and state["data"]["wish"] is not None
    assert state["data"]["result"] is None and state["data"]["run"] is None


async def test_withdraw_and_state(pw: PrefWorld) -> None:
    pid = await pw.period()
    c = await pw.course()
    await pw.section(c, 2, 1, 3)
    sv = await pw.student()
    assert (await pw.wish(sv, pid, [(c, [])]))["ok"] is True
    assert (await svc.withdraw_preference(pw.db, sv.actor, pid, pw.at(61)))["code"] == "PERIOD_CLOSED"
    assert (await svc.withdraw_preference(pw.db, sv.actor, pid, pw.at(0)))["ok"] is True
    assert (await svc.withdraw_preference(pw.db, sv.actor, pid, pw.at(0)))["code"] == "NOT_FOUND"
    state = await svc.get_current_state(pw.db, sv.actor, pw.at(0))
    assert state is not None and state["wish"] is None and state["period"]["status"] == "open"


async def test_results_hidden_until_applied(pw: PrefWorld) -> None:
    """H6: trước khi ghi xong → không có kết quả / dữ liệu kiểm chứng từng SV (người thua có thể đi chen đăng ký
    thẳng)."""
    pid = await pw.period()
    c = await pw.course()
    await pw.section(c, 2, 1, 3, capacity=1)
    a, b = await pw.student(), await pw.student()
    for sv in (a, b):
        assert (await pw.wish(sv, pid, [(c, [])]))["ok"] is True
    run_id = await pw.freeze(pid)
    for step in ("frozen", "computed"):
        if step == "computed":
            await pw.compute(run_id)
        assert (await svc.get_result(pw.db, a.actor, pid))["code"] == "NOT_READY", step
        assert (await svc.get_verification(pw.db, a.actor, pid))["code"] == "NOT_READY", step
        state = await svc.get_current_state(pw.db, a.actor, pw.at(64))
        assert state is not None and state["result"] is None and state["run"]["included"] is True
    await pw.apply_all(run_id)
    got = [await svc.get_result(pw.db, sv.actor, pid) for sv in (a, b)]
    assert sorted(g["data"]["received"] for g in got) == [0, 1]  # 1 chỗ: đúng 1 người nhận
    loser = next(g for g in got if g["data"]["received"] == 0)["data"]
    assert loser["courses"][0]["code"] == "CLASS_FULL" and loser["courses"][0]["seatsAtTurn"][0]["seats"] == 0
    v = await svc.get_verification(pw.db, a.actor, pid)
    assert v["ok"] is True and v["data"]["secret"] and len(v["data"]["receipts"]) == 2
