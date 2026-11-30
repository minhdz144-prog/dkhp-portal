"""T6.05 gói D — giảng viên nhập/khóa điểm + cơ chế thông báo.

Port `scripts/check-grades.ts` (A phân quyền theo lớp, B–C lưu/khóa, D bảng điểm SV; CSV là định dạng ở Next →
vitest `tests/unit/roster-csv.test.ts`) + `scripts/check-notifications.ts` (A cơ chế, B sự kiện khóa điểm).
"""

from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

import pytest
from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase

from app.core.db import Doc
from app.schemas.auth import CurrentUser
from app.services import notification_service, transcript_service
from tests.admin.conftest import Api, login_as


@dataclass
class Klass:
    gv_a: Api
    gv_b: Api
    section: ObjectId
    s1: ObjectId
    s2: ObjectId
    outsider: ObjectId
    s1_user: ObjectId
    s2_user: ObjectId
    sem1: ObjectId
    sem2: ObjectId
    other_course: ObjectId


@pytest.fixture
async def klass(admin: Api, db_test: AsyncDatabase[Doc]) -> Klass:
    """Lớp ZZD101-01 của GV A (2 SV) trong học kỳ 2; GV B dạy lớp khác; 1 SV ngoài lớp."""
    gv_a = await login_as(admin.client, db_test, "lecturer")
    gv_b = await login_as(admin.client, db_test, "lecturer")
    lec_a, _ = (await db_test["lecturers"].insert_many([
        {"userId": gv_a.oid, "lecturerCode": gv_a.actor["username"], "fullName": "GV A", "facultyId": ObjectId()},
        {"userId": gv_b.oid, "lecturerCode": gv_b.actor["username"], "fullName": "GV B", "facultyId": ObjectId()},
    ])).inserted_ids  # fmt: skip
    major = ObjectId()
    u1, u2 = ObjectId(), ObjectId()
    tag = str(ObjectId())[-5:]
    s1, s2, outsider = (await db_test["students"].insert_many([
        {"userId": u1, "studentCode": f"ZZD{tag}1", "fullName": "Sinh Viên Một", "majorId": major, "cohort": 2024},
        {"userId": u2, "studentCode": f"ZZD{tag}2", "fullName": "Sinh Viên Hai", "majorId": major, "cohort": 2024},
        {"userId": ObjectId(), "studentCode": f"ZZD{tag}9", "fullName": "Ngoài Lớp", "majorId": major, "cohort": 2024},
    ])).inserted_ids  # fmt: skip
    sem1, sem2 = (await db_test["semesters"].insert_many([
        {"code": f"ZZD-{tag}-1", "name": "HK kiểm thử 1", "academicYear": "2098-2099", "term": 1,
         "startDate": datetime(2098, 9, 1, tzinfo=UTC), "endDate": datetime(2099, 1, 20, tzinfo=UTC)},
        {"code": f"ZZD-{tag}-2", "name": "HK kiểm thử 2", "academicYear": "2098-2099", "term": 2,
         "startDate": datetime(2099, 2, 15, tzinfo=UTC), "endDate": datetime(2099, 6, 30, tzinfo=UTC)},
    ])).inserted_ids  # fmt: skip
    course, other = (await db_test["courses"].insert_many([
        {"code": f"ZZD{tag[-3:]}01", "name": "Học phần chấm điểm", "credits": 3, "prerequisites": [], "isActive": True},
        {"code": f"ZZD{tag[-3:]}02", "name": "Học phần khác", "credits": 2, "prerequisites": [], "isActive": True},
    ])).inserted_ids  # fmt: skip
    section = (await db_test["classsections"].insert_one({
        "semesterId": sem2, "courseId": course, "code": f"ZZD{tag[-3:]}01-01", "lecturerId": lec_a, "capacity": 10,
        "enrolledCount": 2, "status": "open",
        "schedule": [{"dayOfWeek": 2, "startPeriod": 1, "endPeriod": 3, "weeks": [1, 2, 3], "room": ""}],
    })).inserted_id  # fmt: skip
    await db_test["enrollments"].insert_many(
        [
            {"studentId": st, "classSectionId": section, "semesterId": sem2, "courseId": course, "credits": 3}
            for st in (s1, s2)
        ]
    )
    return Klass(gv_a, gv_b, section, s1, s2, outsider, u1, u2, sem1, sem2, other)


def row(student: ObjectId, a: float | None, m: float | None, f: float | None) -> dict[str, Any]:
    return {"studentId": str(student), "attendance": a, "midterm": m, "final": f}


async def test_object_level_authorization(klass: Klass, admin: Api, db_test: AsyncDatabase[Doc]) -> None:
    k, sid = klass, str(klass.section)
    sheet = {"rows": [row(k.s1, 10, 7, 6.5)]}
    assert (await k.gv_b.raw("GET", f"/lecturer/sections/{sid}")).status_code == 404  # đọc lớp GV khác → như không có
    b_save = await k.gv_b.call("PUT", f"/lecturer/sections/{sid}/grades", sheet)
    assert b_save == {
        "ok": False,
        "error": "Không tìm thấy lớp, hoặc bạn không được phân công lớp này.",
        "code": "NOT_FOUND",
    }
    assert (await k.gv_b.call("POST", f"/lecturer/sections/{sid}/lock"))["code"] == "NOT_FOUND"
    assert await db_test["grades"].count_documents({"classSectionId": k.section}) == 0
    # Có vai trò lecturer nhưng KHÔNG có hồ sơ giảng viên → FORBIDDEN
    orphan = await login_as(admin.client, db_test, "lecturer")
    assert (await orphan.call("PUT", f"/lecturer/sections/{sid}/grades", sheet))["code"] == "FORBIDDEN"
    # Sai vai trò → 403 ở tầng router (trước khi vào service)
    assert (await admin.raw("PUT", f"/lecturer/sections/{sid}/grades", sheet)).status_code == 403
    assert (await k.gv_a.call("PUT", f"/lecturer/sections/{ObjectId()}/grades", sheet))["code"] == "NOT_FOUND"


async def test_save_lock_and_transcript(klass: Klass, db_test: AsyncDatabase[Doc]) -> None:
    k, sid = klass, str(klass.section)
    gv = k.gv_a
    out = await gv.call("PUT", f"/lecturer/sections/{sid}/grades", {"rows": [row(k.outsider, 5, 5, 5)]})
    assert out == {
        "ok": False,
        "error": "Có sinh viên không thuộc lớp này. Vui lòng tải lại trang.",
        "code": "VALIDATION",
    }

    sheet = {"rows": [row(k.s1, 10, None, None), row(k.s2, None, None, None)]}
    partial = await gv.call("PUT", f"/lecturer/sections/{sid}/grades", sheet)
    assert partial == {"ok": True, "data": {"saved": 1}}  # dòng trống hoàn toàn của SV2 bỏ qua
    g1 = await db_test["grades"].find_one({"studentId": k.s1, "semesterId": k.sem2})
    assert g1 is not None and g1["finalScore"] is None and g1["isLocked"] is False and g1["attendance"] == 10
    assert isinstance(g1["attendance"], int)  # 10 chứ không phải 10.0 (như Mongoose)

    early = await gv.call("POST", f"/lecturer/sections/{sid}/lock")
    assert early == {"ok": False, "error": "Còn 2 sinh viên chưa đủ điểm — không thể khóa.", "code": "INCOMPLETE"}

    full = await gv.call(
        "PUT", f"/lecturer/sections/{sid}/grades", {"rows": [row(k.s1, 10, 7, 6.5), row(k.s2, 5, 2, 3)]}
    )
    assert full["data"]["saved"] == 2
    g1 = await db_test["grades"].find_one({"studentId": k.s1, "semesterId": k.sem2})
    g2 = await db_test["grades"].find_one({"studentId": k.s2, "semesterId": k.sem2})
    assert g1 is not None and g2 is not None
    assert (g1["finalScore"], g1["letter"], g1["gpa4"]) == (7, "B", 3)  # 10·10% + 7·30% + 6,5·60% = 7,0
    assert (g2["finalScore"], g2["letter"]) == (2.9, "F")
    assert g1["weights"] == {"attendance": 10, "midterm": 30, "final": 60} and g1["credits"] == 3
    assert g1["classSectionId"] == k.section and g1["createdAt"] < g1["updatedAt"]

    same = await gv.call("PUT", f"/lecturer/sections/{sid}/grades", {"rows": [row(k.s1, 10, 7, 6.5)]})
    assert same == {"ok": True, "data": {"saved": 0}}  # không đổi → không ghi, không nhật ký

    lock = await gv.call("POST", f"/lecturer/sections/{sid}/lock")
    assert lock == {"ok": True, "data": {"locked": 2}}
    after = await gv.call("PUT", f"/lecturer/sections/{sid}/grades", {"rows": [row(k.s1, 9, 9, 9)]})
    assert after["code"] == "LOCKED"
    roster = await gv.call("GET", f"/lecturer/sections/{sid}")
    assert roster["data"]["locked"] is True
    logs = await db_test["auditlogs"].find({"targetId": k.section}).to_list()
    assert sorted(lg["action"] for lg in logs) == ["grade.lock", "grade.update", "grade.update"]
    assert all(lg["actorRole"] == "lecturer" and lg["actorId"] == gv.oid for lg in logs)

    # Khóa = công bố → mỗi SV của lớp nhận 1 thông báo; GV không nhận
    for user in (k.s1_user, k.s2_user):
        note = await db_test["notifications"].find_one({"userId": user, "type": "grade.published"})
        assert note is not None and note["href"] == "/sinh-vien/ket-qua" and "Học phần chấm điểm" in note["title"]
    assert await db_test["notifications"].find_one({"userId": gv.oid}) is None

    # Bảng điểm SV2: trượt ở HK2, có học phần khác đạt 9,0 ở HK1
    await db_test["grades"].insert_one({
        "studentId": k.s2, "courseId": k.other_course, "semesterId": k.sem1, "credits": 2, "finalScore": 9,
        "letter": "A", "gpa4": 4, "isLocked": True,
    })  # fmt: skip
    actor: CurrentUser = {"id": str(k.s2_user), "name": "SV2", "username": "zzd2", "role": "student"}
    t = await transcript_service.get_transcript(db_test, actor)
    assert t is not None
    hk2 = next(s for s in t["semesters"] if s["code"].endswith("-2"))
    assert hk2["term"]["gpa4"] == 0 and hk2["term"]["gpa10"] == 2.9  # GPA học kỳ tính cả học phần trượt
    assert t["summary"]["gpa4"] == 4 and t["summary"]["creditsEarned"] == 2  # tích lũy chỉ tính học phần đạt
    assert t["summary"]["failedPending"] == 1
    assert await transcript_service.get_transcript(db_test, gv.actor) is None


async def test_empty_class_cannot_be_locked(klass: Klass, db_test: AsyncDatabase[Doc]) -> None:
    await db_test["enrollments"].delete_many({"classSectionId": klass.section})
    res = await klass.gv_a.call("POST", f"/lecturer/sections/{klass.section}/lock")
    assert res == {"ok": False, "error": "Lớp chưa có sinh viên.", "code": "EMPTY"}


async def test_grade_validation(klass: Klass) -> None:
    sid = str(klass.section)
    for bad in ([row(klass.s1, 10.5, 1, 1)], [row(klass.s1, 7.25, 1, 1)], [row(klass.s1, -1, 1, 1)]):
        res = await klass.gv_a.raw("PUT", f"/lecturer/sections/{sid}/grades", {"rows": bad})
        assert res.status_code == 422, bad
    too_many = [row(ObjectId(), None, None, None)] * 501
    assert (await klass.gv_a.raw("PUT", f"/lecturer/sections/{sid}/grades", {"rows": too_many})).status_code == 422


# ---------------------------------------------------------------- cơ chế thông báo (check-notifications A)


async def test_notification_mechanics(db_test: AsyncDatabase[Doc]) -> None:
    now = datetime.now(UTC)
    ua, ub = ObjectId(), ObjectId()
    sent = await notification_service.notify(
        db_test, [ua, ub, str(ua)], "enrollment.registered", "Thử", now, href="/sinh-vien"
    )
    assert sent == 2  # trùng id bị gộp
    assert await notification_service.notify(db_test, [], "grade.published", "x", now) == 0
    assert await notification_service.notify(db_test, ["abc"], "grade.published", "x", now) == 0
    await notification_service.notify(
        db_test, [ua], "grade.published", "Liên kết ngoài", now, href="https://evil.example"
    )
    await notification_service.notify(db_test, [ua], "grade.published", "Liên kết //", now, href="//evil.example")
    bad = await notification_service.notify(db_test, [ua], "loai-khong-ton-tai", "x", now)  # type: ignore[arg-type]
    assert bad == 0  # loại lạ → không ghi, KHÔNG ném lỗi

    list_a = await notification_service.list_my_notifications(db_test, str(ua))
    assert len(list_a["items"]) == 3 and list_a["unread"] == 3  # A chỉ thấy của A
    assert all(n["href"] is None for n in list_a["items"] if n["title"].startswith("Liên kết"))
    list_b = await notification_service.list_my_notifications(db_test, str(ub))
    idor = await notification_service.mark_notifications_read(db_test, str(ua), [list_b["items"][0]["id"]], now)
    assert idor["data"]["updated"] == 0  # A không đánh dấu được thông báo của B
    assert (await notification_service.list_my_notifications(db_test, str(ub)))["unread"] == 1
    one = await notification_service.mark_notifications_read(db_test, str(ua), [list_a["items"][0]["id"]], now)
    assert one["data"]["updated"] == 1
    assert (await notification_service.list_my_notifications(db_test, str(ua)))["unread"] == 2
    await notification_service.mark_notifications_read(db_test, str(ua), None, now)
    assert (await notification_service.list_my_notifications(db_test, str(ua)))["unread"] == 0
    assert (await notification_service.list_my_notifications(db_test, str(ub)))["unread"] == 1
    junk = await notification_service.mark_notifications_read(db_test, str(ub), ["khong-phai-id"], now)
    assert junk["data"]["updated"] == 0  # id sai → $in rỗng, KHÔNG phải "đánh dấu tất cả"
