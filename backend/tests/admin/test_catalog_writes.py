"""T6.05 gói A — ghi danh mục: học phần, học kỳ, đợt đăng ký, ngành.

Port `scripts/check-courses.ts` (phần A) + `scripts/check-admin.ts` (A học kỳ, C đợt đăng ký) + ca mới:
ngày giờ theo giờ VN, vòng tiên quyết, chỉ 1 học kỳ hiện tại, không xóa/chuyển đợt đang mở, AuditLog mỗi thao tác.
"""

from datetime import UTC, datetime, timedelta
from typing import Any

from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase

from app.core.db import Doc
from app.domain.datetime_vn import to_datetime_input_vn
from tests.admin.conftest import Api, audit_count

# ---------------------------------------------------------------- học phần


def course(code: str, name: str, prereqs: list[str] | None = None, **over: Any) -> dict[str, Any]:
    body = {
        "code": code,
        "name": name,
        "credits": 3,
        "facultyId": None,
        "description": "",
        "prerequisites": [{"courseId": p, "minScore": 4} for p in prereqs or []],
    }
    return {**body, **over}


async def test_course_crud_and_prerequisite_cycle(admin: Api, db_test: AsyncDatabase[Doc]) -> None:
    a = await admin.call("POST", "/admin/courses", course("zzt101", "Nhập môn kiểm thử"))
    assert a["ok"], a
    doc = await db_test["courses"].find_one({"code": "ZZT101"})
    assert doc is not None and doc["isActive"] is True and doc["createdAt"] == doc["updatedAt"]  # mã tự viết hoa
    a_id = a["data"]["id"]

    dup = await admin.call("POST", "/admin/courses", course("ZZT101", "Trùng mã"))
    assert dup == {"ok": False, "error": "Mã học phần ZZT101 đã tồn tại.", "code": "DUPLICATE"}

    b = await admin.call("POST", "/admin/courses", course("ZZT102", "Kiểm thử nâng cao", [a_id]))
    c = await admin.call("POST", "/admin/courses", course("ZZT103", "Kiểm thử tự động", [b["data"]["id"]]))
    b_id, c_id = b["data"]["id"], c["data"]["id"]
    stored = await db_test["courses"].find_one({"_id": ObjectId(b_id)})
    assert stored is not None and stored["prerequisites"] == [{"courseId": ObjectId(a_id), "minScore": 4}]
    assert isinstance(stored["prerequisites"][0]["minScore"], int)  # 4 chứ không phải 4.0 (như Mongoose)

    # Chu trình gián tiếp A → C → B → A: thông báo chỉ rõ đường vòng
    cycle = await admin.call("PUT", f"/admin/courses/{a_id}", course("ZZT101", "Nhập môn kiểm thử", [c_id]))
    assert cycle["code"] == "PREREQUISITE_INVALID"
    assert "ZZT101 → ZZT103 → ZZT102 → ZZT101" in cycle["error"]
    self_loop = await admin.call("PUT", f"/admin/courses/{a_id}", course("ZZT101", "Nhập môn kiểm thử", [a_id]))
    assert self_loop["code"] == "PREREQUISITE_INVALID" and "ZZT101 → ZZT101" in self_loop["error"]
    missing = await admin.call("POST", "/admin/courses", course("ZZT109", "Tiên quyết ma", [str(ObjectId())]))
    assert missing["code"] == "PREREQUISITE_INVALID" and "không tồn tại" in missing["error"]

    before = await db_test["courses"].find_one({"_id": ObjectId(b_id)})
    upd = await admin.call(
        "PUT", f"/admin/courses/{b_id}", course("ZZT102", "Kiểm thử nâng cao (sửa)", [a_id], credits=4)
    )
    assert upd == {"ok": True, "data": {"id": b_id}}
    after = await db_test["courses"].find_one({"_id": ObjectId(b_id)})
    assert after is not None and before is not None
    assert after["credits"] == 4 and after["name"].endswith("(sửa)") and after["updatedAt"] > before["updatedAt"]
    log = await db_test["auditlogs"].find_one({"targetId": ObjectId(b_id), "action": "admin.update"})
    assert log is not None and log["actorId"] == admin.oid and log["actorRole"] == "admin"
    assert log["metadata"]["before"]["name"] == "Kiểm thử nâng cao"
    assert log["metadata"]["after"] == {"code": "ZZT102", "name": "Kiểm thử nâng cao (sửa)", "credits": 4}

    in_use = await admin.call("DELETE", f"/admin/courses/{a_id}")
    assert in_use == {
        "ok": False,
        "error": "Không thể xóa: học phần đang là tiên quyết của học phần khác.",
        "code": "IN_USE",
    }
    deleted = await admin.call("DELETE", f"/admin/courses/{c_id}")
    assert deleted["ok"] and await db_test["courses"].find_one({"_id": ObjectId(c_id)}) is None
    again = await admin.call("DELETE", f"/admin/courses/{c_id}")
    assert again["code"] == "NOT_FOUND"
    assert await audit_count(db_test, targetType="Course", actorId=admin.oid) == 5  # 3 tạo + 1 sửa + 1 xóa


async def test_course_validation_and_bad_ids(admin: Api, db_test: AsyncDatabase[Doc]) -> None:
    res = await admin.raw("POST", "/admin/courses", course("Z1", "Mã sai định dạng"))
    assert res.status_code == 422 and res.json()["code"] == "VALIDATION"
    twice = str(ObjectId())
    res = await admin.raw("POST", "/admin/courses", course("ZZT201", "Tiên quyết trùng", [twice, twice]))
    assert res.status_code == 422
    res = await admin.raw("POST", "/admin/courses", course("ZZT202", "Quá nhiều tín chỉ", credits=16))
    assert res.status_code == 422
    # \d của Python nhận chữ số Ả Rập "١"; Zod (JS) thì không → API cũng phải chặn
    res = await admin.raw("POST", "/admin/courses", course("ZZT١٢٣", "Chữ số Unicode"))
    assert res.status_code == 422
    assert (await admin.call("PUT", "/admin/courses/khong-phai-id", course("ZZT203", "Id sai")))["code"] == "NOT_FOUND"
    gone = await admin.call("PUT", f"/admin/courses/{ObjectId()}", course("ZZT204", "Không tồn tại"))
    assert gone == {"ok": False, "error": "Học phần không tồn tại hoặc đã bị xóa.", "code": "NOT_FOUND"}


async def test_course_with_class_cannot_be_deleted(admin: Api, db_test: AsyncDatabase[Doc]) -> None:
    created = await admin.call("POST", "/admin/courses", course("ZZT301", "Có lớp mở"))
    cid = ObjectId(created["data"]["id"])
    await db_test["classsections"].insert_one({"courseId": cid, "semesterId": ObjectId(), "code": "ZZT301-01"})
    res = await admin.call("DELETE", f"/admin/courses/{cid}")
    assert res["error"] == "Không thể xóa: học phần đã có lớp học phần được mở."


# ---------------------------------------------------------------- học kỳ


def semester(**over: Any) -> dict[str, Any]:
    body = {
        "academicYear": "2099-2100",
        "term": 1,
        "name": "",
        "startDate": "2099-09-01",
        "endDate": "2100-01-20",
        "minCredits": 10,
        "maxCredits": 20,
        "isCurrent": False,
    }
    return {**body, **over}


async def test_semester_save_and_single_current(admin: Api, db_test: AsyncDatabase[Doc]) -> None:
    a = await admin.call("POST", "/admin/semesters", semester())
    sem_a = a["data"]["id"]
    doc = await db_test["semesters"].find_one({"_id": ObjectId(sem_a)})
    assert doc is not None
    assert doc["code"] == "2099-2100-HK1" and doc["name"] == "Học kỳ 1 năm học 2099–2100"
    assert doc["startDate"] == datetime(2099, 8, 31, 17, 0, tzinfo=UTC)  # 00:00 giờ VN
    assert doc["endDate"] == datetime(2100, 1, 20, 16, 59, 59, 999_000, tzinfo=UTC)  # 23:59:59.999 giờ VN

    dup = await admin.call("POST", "/admin/semesters", semester())
    assert dup == {"ok": False, "error": "Học kỳ 2099-2100-HK1 đã tồn tại.", "code": "DUPLICATE"}

    summer = await admin.call(
        "POST", "/admin/semesters", semester(term=3, startDate="2100-07-01", endDate="2100-08-15")
    )
    summer_doc = await db_test["semesters"].find_one({"_id": ObjectId(summer["data"]["id"])})
    assert summer_doc is not None and summer_doc["name"] == "Học kỳ hè năm học 2099–2100"

    b = await admin.call(
        "POST", "/admin/semesters", semester(term=2, startDate="2100-02-15", endDate="2100-06-30", isCurrent=True)
    )
    sem_b = b["data"]["id"]
    currents = await db_test["semesters"].find({"isCurrent": True}, {"code": 1}).to_list()
    assert [c["code"] for c in currents] == ["2099-2100-HK2"]  # đúng 1 học kỳ hiện tại

    res = await admin.call("PUT", f"/admin/semesters/{sem_a}", semester(isCurrent=True, minCredits=12))
    assert res["ok"]
    currents = await db_test["semesters"].find({"isCurrent": True}, {"code": 1}).to_list()
    assert [c["code"] for c in currents] == ["2099-2100-HK1"]  # học kỳ cũ tự bỏ cờ
    old_b = await db_test["semesters"].find_one({"_id": ObjectId(sem_b)})
    assert old_b is not None and old_b["updatedAt"] > old_b["createdAt"]  # bỏ cờ cũng là cập nhật
    log = await db_test["auditlogs"].find_one({"targetId": ObjectId(sem_a), "action": "admin.update"})
    assert log is not None
    assert log["metadata"] == {
        "code": "2099-2100-HK1",
        "before": {"minCredits": 10, "maxCredits": 20, "isCurrent": False},
    }

    gone = await admin.call("PUT", f"/admin/semesters/{ObjectId()}", semester(term=1))
    assert gone["code"] == "NOT_FOUND"


async def test_semester_validation(admin: Api) -> None:
    for bad in (
        semester(minCredits=30),  # min > max
        semester(academicYear="2099-2101"),  # năm không liền nhau
        semester(startDate="2099-02-30", endDate="2100-01-20"),  # ngày không có thật (vẫn trước ngày kết thúc)
        semester(startDate="2100-02-01", endDate="2100-01-01"),  # kết thúc trước bắt đầu
        semester(term=4),
    ):
        res = await admin.raw("POST", "/admin/semesters", bad)
        assert res.status_code == 422, bad


async def test_semester_in_use_cannot_be_deleted(admin: Api, db_test: AsyncDatabase[Doc]) -> None:
    res = await admin.call("POST", "/admin/semesters", semester(academicYear="2097-2098"))
    sid = ObjectId(res["data"]["id"])
    await db_test["registrationperiods"].insert_one({"semesterId": sid, "name": "ZZA"})
    blocked = await admin.call("DELETE", f"/admin/semesters/{sid}")
    assert blocked == {"ok": False, "error": "Không thể xóa: học kỳ đã có đợt đăng ký.", "code": "IN_USE"}
    await db_test["registrationperiods"].delete_many({"semesterId": sid})
    await db_test["grades"].insert_one({"semesterId": sid, "studentId": ObjectId(), "courseId": ObjectId()})
    blocked = await admin.call("DELETE", f"/admin/semesters/{sid}")
    assert blocked["error"] == "Không thể xóa: học kỳ đã có dữ liệu học tập (điểm/đăng ký)."
    await db_test["grades"].delete_many({"semesterId": sid})
    assert (await admin.call("DELETE", f"/admin/semesters/{sid}"))["ok"]
    log = await db_test["auditlogs"].find_one({"targetId": sid, "action": "admin.delete"})
    assert log is not None and log["metadata"] == {"code": "2097-2098-HK1"}


# ---------------------------------------------------------------- đợt đăng ký


async def test_registration_period_rules(admin: Api, db_test: AsyncDatabase[Doc], major: ObjectId) -> None:
    sem_a = (await admin.call("POST", "/admin/semesters", semester(academicYear="2095-2096")))["data"]["id"]
    hk2 = semester(academicYear="2095-2096", term=2, startDate="2096-02-01", endDate="2096-06-01")
    sem_b = (await admin.call("POST", "/admin/semesters", hk2))["data"]["id"]
    now = datetime.now(UTC)

    def period(**over: Any) -> dict[str, Any]:
        body = {
            "semesterId": sem_a,
            "name": "Đợt kiểm thử",
            "openAt": to_datetime_input_vn(now - timedelta(hours=1)),
            "closeAt": to_datetime_input_vn(now + timedelta(hours=1)),
            "cancelDeadline": "",
            "targetCohorts": [2025, 2024, 2025],
            "targetMajorIds": [str(major), str(major)],
        }
        return {**body, **over}

    p1 = await admin.call("POST", "/admin/registration-periods", period())
    assert p1["ok"], p1
    p1_id = p1["data"]["id"]
    listed = await admin.call("GET", f"/admin/registration-periods?semesterId={sem_a}")
    assert listed["data"]["items"][0]["status"] == "open"
    stored = await db_test["registrationperiods"].find_one({"_id": ObjectId(p1_id)})
    assert stored is not None
    assert stored["targetCohorts"] == [2024, 2025] and stored["targetMajorIds"] == [major]  # bỏ trùng + sắp
    assert stored["cancelDeadline"] is None

    tz = await admin.call("POST", "/admin/registration-periods",
                          period(name="Đợt giờ VN", openAt="2099-01-01T08:00", closeAt="2099-01-02T17:00",
                                 cancelDeadline="2099-01-02T12:00"))  # fmt: skip
    tz_doc = await db_test["registrationperiods"].find_one({"_id": ObjectId(tz["data"]["id"])})
    assert tz_doc is not None
    assert tz_doc["openAt"] == datetime(2099, 1, 1, 1, 0, tzinfo=UTC)  # 08:00 giờ VN = 01:00 UTC
    assert tz_doc["cancelDeadline"] == datetime(2099, 1, 2, 5, 0, tzinfo=UTC)

    del_open = await admin.call("DELETE", f"/admin/registration-periods/{p1_id}")
    assert del_open["code"] == "IN_USE" and "đang mở" in del_open["error"]
    move_open = await admin.call("PUT", f"/admin/registration-periods/{p1_id}", period(semesterId=sem_b))
    assert move_open == {"ok": False, "error": "Đợt đang mở — không thể chuyển sang học kỳ khác.", "code": "IN_USE"}
    rename = await admin.call("PUT", f"/admin/registration-periods/{p1_id}", period(name="Đợt kiểm thử (sửa)"))
    assert rename["ok"]
    log = await db_test["auditlogs"].find_one({"targetId": ObjectId(p1_id), "action": "admin.update"})
    assert log is not None and log["metadata"]["before"]["openAt"] == stored["openAt"]

    assert (await admin.call("DELETE", f"/admin/registration-periods/{tz['data']['id']}"))["ok"]  # chưa mở → xóa được
    assert (await admin.call("DELETE", f"/admin/registration-periods/{tz['data']['id']}"))["code"] == "NOT_FOUND"

    ghost_sem = await admin.call("POST", "/admin/registration-periods", period(semesterId=str(ObjectId())))
    assert ghost_sem == {"ok": False, "error": "Học kỳ không tồn tại.", "code": "INVALID_REFERENCE"}
    ghost_major = await admin.call("POST", "/admin/registration-periods", period(targetMajorIds=[str(ObjectId())]))
    assert ghost_major["code"] == "INVALID_REFERENCE"

    for bad in (
        period(closeAt="2000-01-01T00:00"),  # đóng trước mở
        period(cancelDeadline="2000-01-01T00:00"),  # hạn hủy trước mở
        period(openAt="2099-13-01T08:00"),  # tháng 13
        period(targetCohorts=[1999]),
    ):
        assert (await admin.raw("POST", "/admin/registration-periods", bad)).status_code == 422, bad
    assert await audit_count(db_test, targetType="RegistrationPeriod", actorId=admin.oid) == 4  # 2 tạo, 1 sửa, 1 xóa


# ---------------------------------------------------------------- ngành


async def test_update_major(admin: Api, db_test: AsyncDatabase[Doc], major: ObjectId, faculty: ObjectId) -> None:
    before = await db_test["majors"].find_one({"_id": major})
    res = await admin.call(
        "PUT", f"/admin/majors/{major}", {"name": "Ngành ZZA (sửa)", "nameEn": "", "facultyId": None}
    )
    assert res == {"ok": True, "data": {"id": str(major)}}
    after = await db_test["majors"].find_one({"_id": major})
    assert after is not None and after["name"] == "Ngành ZZA (sửa)" and after["facultyId"] is None
    assert before is not None and "updatedAt" in after
    log = await db_test["auditlogs"].find_one({"targetId": major, "action": "admin.update", "targetType": "Major"})
    assert log is not None and log["metadata"] == {"code": "ZZA7480103", "name": "Ngành ZZA (sửa)"}

    ghost = await admin.call(
        "PUT", f"/admin/majors/{major}", {"name": "Ngành ZZA", "nameEn": "", "facultyId": str(ObjectId())}
    )
    assert ghost == {"ok": False, "error": "Khoa không tồn tại.", "code": "INVALID_REFERENCE"}
    missing = await admin.call(
        "PUT", f"/admin/majors/{ObjectId()}", {"name": "Ngành ZZA", "nameEn": "", "facultyId": str(faculty)}
    )
    assert missing["code"] == "NOT_FOUND"
    restore = await admin.call(
        "PUT", f"/admin/majors/{major}", {"name": "Ngành ZZA", "nameEn": "ZZA major", "facultyId": str(faculty)}
    )
    assert restore["ok"]
