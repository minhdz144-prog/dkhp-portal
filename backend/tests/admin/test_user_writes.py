"""T6.05 gói C — người dùng (PĐT).

Port `scripts/check-users.ts` (tạo/sửa/đặt lại mật khẩu — đổi mật khẩu đã có ở `tests/auth`) + phần "đặt lại mật khẩu
→ thông báo" của `check-notifications.ts`. Ca mới: tạo tài khoản là 1 transaction (lỗi giữa chừng không để lại tài
khoản mồ côi), mật khẩu tạm không lọt vào nhật ký/thông báo.
"""

import re
from datetime import UTC, datetime

from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase

from app.core.db import Doc
from app.services import auth_service, registration_board_service
from tests.admin.conftest import Api, login_as
from tests.enrollment.conftest import World, world  # noqa: F401  # học kỳ hiện tại + đợt mở cho màn hình đăng ký

# ---------------------------------------------------------------- người dùng


async def login_ok(db: AsyncDatabase[Doc], username: str, password: str) -> str | None:
    res = await auth_service.login(db, username, password, f"zzc-ip-{ObjectId()}", datetime.now(UTC))
    return res["data"]["token"] if res["ok"] else None


async def test_create_reset_update_student(
    admin: Api,
    db_test: AsyncDatabase[Doc],
    major: ObjectId,
    world: World,  # noqa: F811
) -> None:
    code = f"24{int(str(ObjectId())[-8:], 16) % 10**8:08d}"
    body = {
        "studentCode": code,
        "fullName": "Sinh Viên Kiểm Thử",
        "majorId": str(major),
        "cohort": 2024,
        "className": "24DPM1",
    }
    sv = await admin.call("POST", "/admin/students", body)
    assert sv["ok"], sv
    temp = sv["data"]["tempPassword"]
    assert re.fullmatch(r"Lt@[A-HJ-NP-Za-km-z2-9]{5}-[A-HJ-NP-Za-km-z2-9]{5}", temp) and sv["data"]["username"] == code
    stu = await db_test["students"].find_one({"_id": ObjectId(sv["data"]["id"])})
    assert stu is not None and stu["status"] == "dang-hoc" and stu["enrollmentRevision"] == 0
    user = await db_test["user"].find_one({"_id": stu["userId"]})
    assert user is not None
    assert user["username"] == code and user["email"] == f"{code}@lotrinh.local" and user["role"] == "student"
    log = await db_test["auditlogs"].find_one({"targetId": stu["_id"], "action": "admin.create"})
    assert log is not None and log["metadata"] == {"code": code}

    dup = await admin.call("POST", "/admin/students", body)
    assert dup == {"ok": False, "error": f"Mã sinh viên {code} đã tồn tại.", "code": "DUPLICATE"}
    other = f"{code[:-1]}{(int(code[-1]) + 1) % 10}"
    bad_major = await admin.call("POST", "/admin/students", {**body, "studentCode": other, "majorId": str(ObjectId())})
    assert bad_major["code"] == "INVALID_REFERENCE"
    assert await db_test["user"].find_one({"username": other}) is None  # không tạo tài khoản mồ côi

    # Đăng nhập bằng mật khẩu tạm → PĐT đặt lại → phiên cũ bị THU HỒI, mật khẩu cũ hết dùng, mật khẩu mới dùng được
    old_token = await login_ok(db_test, code, temp)
    assert old_token and await auth_service.me(db_test, old_token, datetime.now(UTC)) is not None
    await db_test["loginlocks"].insert_one(
        {"username": code, "failures": 5, "lockedUntil": datetime(2999, 1, 1, tzinfo=UTC)}
    )
    reset = await admin.call("POST", f"/admin/students/{sv['data']['id']}/reset-password")
    assert reset["ok"] and reset["data"]["username"] == code
    new_temp = reset["data"]["tempPassword"]
    assert new_temp != temp
    assert await auth_service.me(db_test, old_token, datetime.now(UTC)) is None
    assert await db_test["loginlocks"].find_one({"username": code}) is None  # gỡ khóa tạm
    assert await login_ok(db_test, code, temp) is None
    assert await login_ok(db_test, code, new_temp) is not None
    reset_log = await db_test["auditlogs"].find_one({"targetId": stu["_id"], "metadata.action": "reset-password"})
    assert reset_log is not None and new_temp not in str(reset_log)  # nhật ký KHÔNG chứa mật khẩu
    note = await db_test["notifications"].find_one({"userId": stu["userId"], "type": "account.password_reset"})
    assert note is not None and note["href"] == "/sinh-vien/tai-khoan" and new_temp not in str(note)

    upd = await admin.call(
        "PUT",
        f"/admin/students/{sv['data']['id']}",
        {"fullName": "Sinh Viên Đã Đổi Tên", "className": "24DPM9", "status": "bao-luu"},
    )
    assert upd["ok"]
    user = await db_test["user"].find_one({"_id": stu["userId"]})
    assert user is not None and user["name"] == "Sinh Viên Đã Đổi Tên"  # đồng bộ tên tài khoản
    upd_log = await db_test["auditlogs"].find_one({"targetId": stu["_id"], "metadata.statusAfter": "bao-luu"})
    assert upd_log is not None and upd_log["metadata"]["statusBefore"] == "dang-hoc"
    actor = {"id": str(stu["userId"]), "name": "x", "username": code, "role": "student"}
    board = await registration_board_service.get_registration_board(db_test, actor, world.now)  # type: ignore[arg-type]
    assert board is not None and board["period"]["kind"] == "not-eligible"  # bảo lưu → luật 1 chặn

    nobody = {"fullName": "Không Có Ai", "className": "", "status": "dang-hoc"}
    assert (await admin.call("PUT", f"/admin/students/{ObjectId()}", nobody))["code"] == "NOT_FOUND"
    assert (await admin.call("POST", f"/admin/students/{ObjectId()}/reset-password"))["code"] == "NOT_FOUND"


async def test_create_and_update_lecturer(admin: Api, db_test: AsyncDatabase[Doc], faculty: ObjectId) -> None:
    code = f"ZZC{int(str(ObjectId())[-6:], 16) % 10**6:06d}"
    body = {"lecturerCode": code, "fullName": "Giảng Viên Kiểm Thử", "facultyId": str(faculty), "academicTitle": "ThS."}
    gv = await admin.call("POST", "/admin/lecturers", body)
    assert gv["ok"], gv
    assert gv["data"]["username"] == code.lower()  # mã GV tự viết thường
    lec = await db_test["lecturers"].find_one({"_id": ObjectId(gv["data"]["id"])})
    assert lec is not None and lec["lecturerCode"] == code.lower() and lec["facultyId"] == faculty
    assert (await admin.call("POST", "/admin/lecturers", body))["code"] == "DUPLICATE"

    bad = await admin.call("PUT", f"/admin/lecturers/{gv['data']['id']}", {**body, "facultyId": str(ObjectId())})
    assert bad == {"ok": False, "error": "Khoa không tồn tại.", "code": "INVALID_REFERENCE"}
    upd = await admin.call(
        "PUT",
        f"/admin/lecturers/{gv['data']['id']}",
        {"fullName": "Giảng Viên Đổi Tên", "facultyId": str(faculty), "academicTitle": "TS."},
    )
    assert upd["ok"]
    user = await db_test["user"].find_one({"_id": lec["userId"]})
    assert user is not None and user["name"] == "Giảng Viên Đổi Tên" and user["role"] == "lecturer"
    reset = await admin.call("POST", f"/admin/lecturers/{gv['data']['id']}/reset-password")
    assert reset["ok"]
    note = await db_test["notifications"].find_one({"userId": lec["userId"], "type": "account.password_reset"})
    assert note is not None and note["href"] == "/giang-vien/tai-khoan"


async def test_account_creation_is_atomic(admin: Api, db_test: AsyncDatabase[Doc], major: ObjectId) -> None:
    """Tên đăng nhập đã bị 1 tài khoản KHÁC chiếm (không có hồ sơ SV) → E11000 ở `user` → transaction hủy hết."""
    code = f"25{int(str(ObjectId())[-8:], 16) % 10**8:08d}"
    await login_as(admin.client, db_test, "student", username=code)
    before = await db_test["students"].count_documents({})
    res = await admin.call("POST", "/admin/students", {
        "studentCode": code, "fullName": "Trùng Tài Khoản", "majorId": str(major), "cohort": 2025, "className": "",
    })  # fmt: skip
    assert res == {"ok": False, "error": f"Tài khoản {code} đã tồn tại.", "code": "DUPLICATE"}
    assert await db_test["students"].count_documents({}) == before
    assert await db_test["user"].count_documents({"username": code}) == 1


async def test_user_validation(admin: Api, major: ObjectId) -> None:
    for bad in (
        {"studentCode": "123", "fullName": "Sinh Viên Sai", "majorId": str(major), "cohort": 2024, "className": ""},
        {"studentCode": "2400000001", "fullName": "Ab", "majorId": str(major), "cohort": 2024, "className": ""},
        {"studentCode": "2400000001", "fullName": "Sinh Viên Sai", "majorId": "x", "cohort": 2024, "className": ""},
        {
            "studentCode": "2400000001",
            "fullName": "Sinh Viên Sai",
            "majorId": str(major),
            "cohort": 1999,
            "className": "",
        },
    ):
        assert (await admin.raw("POST", "/admin/students", bad)).status_code == 422, bad
    bad_gv = {"lecturerCode": "1gv", "fullName": "Giảng Viên Sai", "facultyId": str(ObjectId()), "academicTitle": ""}
    res = await admin.raw("POST", "/admin/lecturers", bad_gv)
    assert res.status_code == 422
    res = await admin.raw(
        "PUT", f"/admin/students/{ObjectId()}", {"fullName": "Sinh Viên", "className": "", "status": "nghi"}
    )
    assert res.status_code == 422
