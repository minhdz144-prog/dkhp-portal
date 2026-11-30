"""MẬT KHẨU BAN ĐẦU theo ngày sinh (T11.03): hàm thuần, tạo tài khoản, giới hạn sai cộng dồn (RT1), hết hạn, cờ.

Giờ cố định NĂM 2030: TTL monitor của MongoDB xóa bản ghi có mốc trong quá khứ giữa test (bài học T10.06).
"""

import asyncio
import itertools
import re
from collections.abc import AsyncIterator
from datetime import UTC, date, datetime, timedelta
from typing import Any

import pytest
from bson import ObjectId
from bson.errors import InvalidDocument
from httpx import AsyncClient
from pymongo import AsyncMongoClient, monitoring
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.database import AsyncDatabase

from app.api.deps import get_now
from app.core import security
from app.core.config import settings
from app.core.db import Doc, with_transaction
from app.domain.initial_password import (
    FLAGGED_SESSION_MINUTES,
    INITIAL_PASSWORD_DAYS,
    MAX_INITIAL_FAILURES,
    account_state,
    initial_password,
    weak_reason,
)
from app.main import app
from app.services import auth_service, password_service
from app.services.auth_service import WRONG_CREDENTIALS, login, me
from tests.support.auth import Api, login_as

T0 = datetime(2030, 3, 15, 2, 0, tzinfo=UTC)
PREFIX = "Zz@"
DOB = date(2006, 3, 5)
_n = itertools.count(1)


def ip() -> str:
    return f"zz-ip-{ObjectId()}"


def new_code() -> str:
    return f"24{int(str(ObjectId())[-8:], 16) % 10**8:08d}"


@pytest.fixture
def prefix(monkeypatch: pytest.MonkeyPatch) -> str:
    monkeypatch.setattr(settings, "default_password_prefix", PREFIX)
    monkeypatch.setattr(settings, "edu_email_domains", "truong.example")
    return PREFIX


@pytest.fixture(scope="module")
async def admin(client: AsyncClient, db_test: AsyncDatabase[Doc]) -> Api:
    """PĐT đăng nhập "lúc T0" — phiên phải còn hạn theo đồng hồ giả 2030."""
    api = await login_as(client, db_test, "admin")
    await db_test["auth_sessions"].update_many({"userId": api.oid}, {"$set": {"expiresAt": T0 + timedelta(days=60)}})
    return api


@pytest.fixture(scope="module")
async def faculty(db_test: AsyncDatabase[Doc]) -> ObjectId:
    return (await db_test["faculties"].insert_one({"name": "Khoa ZZI", "slug": "khoa-zzi", "type": "khoa"})).inserted_id


@pytest.fixture(scope="module")
async def major(db_test: AsyncDatabase[Doc], faculty: ObjectId) -> ObjectId:
    doc = {"code": "ZZI7480103", "name": "Ngành ZZI", "nameEn": "ZZI", "facultyId": faculty}
    return (await db_test["majors"].insert_one(doc)).inserted_id


@pytest.fixture
def clock() -> Any:
    def set_now(value: datetime) -> None:
        app.dependency_overrides[get_now] = lambda: value

    set_now(T0)
    yield set_now
    app.dependency_overrides.pop(get_now, None)


async def make_flagged(db: AsyncDatabase[Doc], password: str = "Zz@05032006", **extra: Any) -> tuple[str, ObjectId]:
    """Tài khoản SV đang dùng mật khẩu ban đầu (như PĐT vừa tạo lúc T0)."""
    name, uid = f"zzi{next(_n):05d}", ObjectId()
    await db["user"].insert_one(
        {
            "_id": uid,
            "name": f"ZZ {name}",
            "email": f"{name}@test.lotrinh.local",
            "username": name,
            "role": "student",
            "dateOfBirth": DOB.isoformat(),
            "mustChangePassword": True,
            "initialPasswordExpiresAt": T0 + timedelta(days=INITIAL_PASSWORD_DAYS),
            "initialPasswordFailures": 0,
            "passwordVersion": 0,
            **extra,
        }
    )
    await auth_service.create_credential(db, uid, password, T0)
    return name, uid


async def make_normal(db: AsyncDatabase[Doc], password: str = "BinhThuong@1") -> tuple[str, ObjectId]:
    name, uid = f"zzo{next(_n):05d}", ObjectId()
    await db["user"].insert_one(
        {"_id": uid, "name": name, "email": f"{name}@test.lotrinh.local", "username": name, "role": "student"}
    )
    await auth_service.create_credential(db, uid, password, T0)
    return name, uid


# ---------------------------------------------------------------- hàm thuần


def test_initial_password_is_prefix_plus_ddmmyyyy() -> None:
    assert initial_password("Zz@", date(2006, 3, 5)) == "Zz@05032006"
    assert initial_password("Nts@", date(1999, 12, 31)) == "Nts@31121999"


@pytest.mark.parametrize(
    "password",
    [
        "Abc05032006",  # ddMMyyyy
        "Abc20060305",  # yyyyMMdd
        "Abc050306x",  # ddMMyy
        "Abc 05/03/2006",  # có dấu ngăn cách
        "2006-03-05abc",
        "x2451010123",  # mã đăng nhập
        "ZZ@khac123456",  # bắt đầu bằng tiền tố (không phân biệt hoa thường)
        "zz@Khac123456",
    ],
)
def test_weak_passwords_are_refused(password: str) -> None:
    assert weak_reason(password, username="2451010123", dob=DOB, prefix="Zz@") is not None


@pytest.mark.parametrize("password", ["MatKhauMoi9", "abcZz@1234", "Duong2006xanh", "05-Mar-nam-06"])
def test_reasonable_passwords_pass(password: str) -> None:
    assert weak_reason(password, username="2451010123", dob=DOB, prefix="Zz@") is None


def test_weak_reason_ignores_case_of_username_and_missing_dob() -> None:
    assert weak_reason("xxGV001xx1", username="gv001", dob=None, prefix="") is not None
    assert weak_reason("MatKhau05032006", username="gv001", dob=None, prefix="") is None  # không biết ngày sinh
    assert weak_reason("BatKy@12345", username="gv001", dob=None, prefix="") is None  # tiền tố trống không chặn ai


def test_account_state() -> None:
    until = T0 + timedelta(days=1)
    assert account_state({}, T0) == "active"  # tài khoản mẫu / cũ: không có trường nào
    assert account_state({"mustChangePassword": False, "activatedAt": T0}, T0) == "active"
    flagged: Doc = {"mustChangePassword": True, "initialPasswordExpiresAt": until, "initialPasswordFailures": 9}
    assert account_state(flagged, T0) == "pending"
    assert account_state(flagged, until) == "expired"
    assert account_state({**flagged, "initialPasswordFailures": 10}, T0) == "voided"


# ---------------------------------------------------------------- PĐT tạo tài khoản


def student_body(major_id: ObjectId, code: str, **extra: Any) -> dict[str, Any]:
    return {
        "studentCode": code,
        "fullName": "Sinh Viên Ban Đầu",
        "majorId": str(major_id),
        "cohort": 2024,
        "className": "24DPM1",
        **extra,
    }


async def test_create_student_with_prefix(
    admin: Api,
    db_test: AsyncDatabase[Doc],
    major: ObjectId,
    prefix: str,
    clock: Any,
) -> None:
    code = new_code()
    res = await admin.call("POST", "/admin/students", student_body(major, code, dateOfBirth="2006-03-05"))
    assert res["ok"], res
    assert res["data"]["tempPassword"] == "Zz@05032006"
    user = await db_test["user"].find_one({"username": code})
    assert user is not None
    assert user["mustChangePassword"] is True
    assert user["initialPasswordExpiresAt"] == T0 + timedelta(days=14)
    assert user["initialPasswordFailures"] == 0
    assert user["dateOfBirth"] == "2006-03-05"
    # ngày sinh KHÔNG vào hồ sơ (công cụ AI + danh sách đọc `students`), KHÔNG vào nhật ký
    student = await db_test["students"].find_one({"studentCode": code})
    assert student is not None and "dateOfBirth" not in student
    log = await db_test["auditlogs"].find_one({"targetId": student["_id"], "action": "admin.create"})
    assert log is not None and log["metadata"] == {"code": code}
    # đăng nhập được, phiên có cờ sống ≤ 30 phút
    out = await login(db_test, code, "Zz@05032006", ip(), T0)
    assert out["ok"] and out["data"]["user"]["mustChangePassword"] is True
    expires = datetime.fromisoformat(out["data"]["expiresAt"])
    assert expires == T0 + timedelta(minutes=FLAGGED_SESSION_MINUTES)


async def test_create_student_without_prefix_or_dob_keeps_random_password(
    admin: Api,
    db_test: AsyncDatabase[Doc],
    major: ObjectId,
    clock: Any,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    random_pw = re.compile(r"Lt@[A-HJ-NP-Za-km-z2-9]{5}-[A-HJ-NP-Za-km-z2-9]{5}")
    # tiền tố trống (mặc định) — có ngày sinh vẫn ngẫu nhiên
    res = await admin.call("POST", "/admin/students", student_body(major, new_code(), dateOfBirth="2006-03-05"))
    assert random_pw.fullmatch(res["data"]["tempPassword"])
    # có tiền tố nhưng frontend cũ chưa gửi ngày sinh (thứ tự deploy) → ngẫu nhiên
    monkeypatch.setattr(settings, "default_password_prefix", PREFIX)
    code = new_code()
    res = await admin.call("POST", "/admin/students", student_body(major, code))
    assert random_pw.fullmatch(res["data"]["tempPassword"])
    user = await db_test["user"].find_one({"username": code})
    assert user is not None and user["mustChangePassword"] is True and user.get("dateOfBirth") is None


async def test_lecturer_and_reset_are_random_but_flagged(
    admin: Api,
    db_test: AsyncDatabase[Doc],
    major: ObjectId,
    faculty: ObjectId,
    prefix: str,
    clock: Any,
) -> None:
    gv = f"zzc{int(str(ObjectId())[-6:], 16) % 10**6:06d}"
    body = {"lecturerCode": gv, "fullName": "Giảng Viên Ban Đầu", "facultyId": str(faculty), "academicTitle": ""}
    res = await admin.call("POST", "/admin/lecturers", body)
    assert res["data"]["tempPassword"].startswith("Lt@")
    user = await db_test["user"].find_one({"username": gv})
    assert user is not None and user["mustChangePassword"] is True

    code = new_code()
    sv = await admin.call("POST", "/admin/students", student_body(major, code, dateOfBirth="2006-03-05"))
    reset = await admin.call("POST", f"/admin/students/{sv['data']['id']}/reset-password")
    assert reset["data"]["tempPassword"].startswith("Lt@"), "đặt lại = ngẫu nhiên, KHÔNG quay về mật khẩu đoán được"
    user = await db_test["user"].find_one({"username": code})
    assert user is not None and user["mustChangePassword"] is True
    assert user["initialPasswordExpiresAt"] == T0 + timedelta(days=14)
    assert (await login(db_test, code, "Zz@05032006", ip(), T0))["ok"] is False


async def test_create_validates_dob_and_email(
    admin: Api,
    db_test: AsyncDatabase[Doc],
    major: ObjectId,
    prefix: str,
    clock: Any,
) -> None:
    for bad in (
        "2006-02-30",
        "05/03/2006",
        "1899-01-01",
        "2030-03-16",
    ):  # ngày không có / sai dạng / quá xa / tương lai
        res = await admin.raw("POST", "/admin/students", student_body(major, new_code(), dateOfBirth=bad))
        assert res.status_code == 422, bad
    code = new_code()
    res = await admin.call("POST", "/admin/students", student_body(major, code, email="  SV.A@Truong.Example "))
    assert res["ok"], res
    user = await db_test["user"].find_one({"username": code})
    assert user is not None and user["email"] == "sv.a@truong.example"
    for email, err in (
        ("sv.a@truong.example", "EMAIL_TAKEN"),
        ("a@khac.example", "EMAIL_DOMAIN"),
        ("a@lotrinh.local", "EMAIL_DOMAIN"),
    ):
        taken = new_code()
        res = await admin.call("POST", "/admin/students", student_body(major, taken, email=email))
        assert res["code"] == err, (email, res)
        assert await db_test["user"].find_one({"username": taken}) is None  # không còn tài khoản mồ côi
        assert await db_test["students"].find_one({"studentCode": taken}) is None


async def test_account_policy_endpoint(admin: Api, prefix: str) -> None:
    res = await admin.call("GET", "/admin/account-policy")
    assert res["data"] == {
        "initialPasswordByBirthDate": True,
        "emailDomains": ["truong.example"],
        "expiresInDays": 14,
        "maxFailures": 10,
    }
    assert PREFIX not in str(res), "không trả tiền tố ra giao diện"


# ---------------------------------------------------------------- RT1: dò mật khẩu ban đầu


async def test_ten_cumulative_failures_void_the_initial_password(db_test: AsyncDatabase[Doc]) -> None:
    """Sai 10 lần RẢI qua các lần khóa 15 phút → mật khẩu ĐÚNG cũng hỏng (khóa tạm tự đếm lại, bộ đếm này thì không)."""
    name, uid = await make_flagged(db_test)
    now, wrong = T0, 0
    while wrong < MAX_INITIAL_FAILURES:
        out = await login(db_test, name, f"doan-{wrong}", ip(), now)
        if out["code"] == "ACCOUNT_LOCKED":
            now += timedelta(minutes=16)
            continue
        assert out["code"] == "INVALID_CREDENTIALS"
        wrong += 1
        now += timedelta(seconds=1)
    now += timedelta(minutes=16)
    out = await login(db_test, name, "Zz@05032006", ip(), now)
    assert out == {"ok": False, "error": WRONG_CREDENTIALS, "code": "INVALID_CREDENTIALS"}, "không có mã lỗi riêng"
    logs = await db_test["auditlogs"].find({"targetId": uid, "action": "account.initial_password_voided"}).to_list()
    assert len(logs) == 1
    # mã đăng nhập trong nhật ký → PĐT biết NGAY tài khoản nào bị dò (không phải mở từng hộp thoại)
    assert logs[0]["actorRole"] == "system" and logs[0]["metadata"] == {"code": name}
    user = await db_test["user"].find_one({"_id": uid})
    assert user is not None and account_state(user, now) == "voided"
    assert now < T0 + timedelta(days=INITIAL_PASSWORD_DAYS), "bị vô hiệu vì số lần sai, không phải vì hết hạn"


async def test_parallel_guessing_never_evaluates_more_than_ten(
    db_test: AsyncDatabase[Doc], monkeypatch: pytest.MonkeyPatch
) -> None:
    """20 lần đoán SONG SONG: lượt được GIỮ nguyên tử, thành công đòi có lượt → không bao giờ quá 10 lần được tính."""
    monkeypatch.setattr(auth_service, "MAX_FAILED", 10_000)  # bỏ khóa tạm 5 lần để chỉ đo giới hạn cộng dồn
    name, uid = await make_flagged(db_test)
    results = await asyncio.gather(*(login(db_test, name, f"doan-{i}", ip(), T0) for i in range(20)))
    assert all(r["code"] == "INVALID_CREDENTIALS" for r in results)
    user = await db_test["user"].find_one({"_id": uid})
    assert user is not None and user["initialPasswordFailures"] == MAX_INITIAL_FAILURES  # không vượt
    assert await db_test["auditlogs"].count_documents({"targetId": uid}) == 1  # vô hiệu đúng 1 lần
    assert (await login(db_test, name, "Zz@05032006", ip(), T0))["ok"] is False


async def test_voiding_never_overwrites_a_password_set_in_between(
    db_test: AsyncDatabase[Doc], monkeypatch: pytest.MonkeyPatch
) -> None:
    """Lượt sai thứ 10 đang chạy dở, PĐT (hoặc chủ tài khoản) đặt mật khẩu MỚI xong → lệnh vô hiệu không được đè lên."""
    name, uid = await make_flagged(db_test, initialPasswordFailures=MAX_INITIAL_FAILURES - 1)
    real = auth_service.register_failure_atomic

    async def reset_in_between(*args: Any, **kw: Any) -> None:
        await real(*args, **kw)
        assert await auth_service.set_password(db_test, str(uid), "MatKhauMoi@9", T0)

    monkeypatch.setattr(auth_service, "register_failure_atomic", reset_in_between)
    assert (await login(db_test, name, "doan-sai-lan-10", ip(), T0))["ok"] is False
    monkeypatch.undo()
    assert (await login(db_test, name, "MatKhauMoi@9", ip(), T0))["ok"], "mật khẩu mới bị lệnh vô hiệu ghi đè"
    assert await db_test["auditlogs"].count_documents({"targetId": uid}) == 0, "nhật ký không được ghi 'vô hiệu' sai"


async def test_voiding_and_reset_are_serialized(db_test: AsyncDatabase[Doc]) -> None:
    """Vô hiệu và PĐT đặt lại chạy xen nhau ở MỌI độ lệch → không bao giờ "mật khẩu mới + trạng thái hết lượt"
    (mật khẩu mới ĐÚNG cũng bị từ chối, PĐT thấy "bị vô hiệu")."""
    new_hash = await security.hash_password("MatKhauMoi@9")
    until = T0 + timedelta(days=INITIAL_PASSWORD_DAYS)
    for lag_ms in range(0, 130, 10):
        name, uid = await make_flagged(db_test, initialPasswordFailures=MAX_INITIAL_FAILURES)
        account = await db_test["account"].find_one({"userId": uid})
        assert account is not None
        guessed = str(account["password"])

        async def reset(uid: ObjectId = uid, lag_ms: int = lag_ms) -> None:
            await asyncio.sleep(lag_ms / 1000)

            async def tx(s: AsyncClientSession) -> Doc | None:
                return await password_service.apply_new_password(
                    db_test, uid, new_hash, now=T0, session=s, must_change_until=until
                )

            assert await with_transaction(tx) is not None

        await asyncio.gather(password_service.void_initial_password(db_test, uid, name, guessed, T0), reset())
        account, user = await db_test["account"].find_one({"userId": uid}), await db_test["user"].find_one({"_id": uid})
        assert account is not None and account["password"] == new_hash, f"lệch {lag_ms} ms"
        assert user is not None and account_state(user, T0) == "pending", f"lệch {lag_ms} ms"
        assert user["initialPasswordFailures"] == 0


async def test_voiding_is_atomic(db_test: AsyncDatabase[Doc]) -> None:
    """Hỏng ở lệnh cuối (ghi nhật ký) → băm và trạng thái giữ nguyên, không có "vô hiệu mà không có nhật ký"."""
    name, uid = await make_flagged(db_test, initialPasswordFailures=MAX_INITIAL_FAILURES - 1)
    before = await db_test["account"].find_one({"userId": uid})
    assert before is not None
    unencodable: Any = object()  # nhật ký không mã hóa được sang BSON → lỗi ở lệnh thứ 3
    with pytest.raises(InvalidDocument):
        await password_service.void_initial_password(db_test, uid, unencodable, str(before["password"]), T0)
    after, user = await db_test["account"].find_one({"userId": uid}), await db_test["user"].find_one({"_id": uid})
    assert after == before
    assert user is not None and "initialPasswordVoided" not in user
    assert user["initialPasswordFailures"] == MAX_INITIAL_FAILURES - 1
    assert (await login(db_test, name, "Zz@05032006", ip(), T0))["ok"]


async def test_state_stays_voided_after_a_late_refund(db_test: AsyncDatabase[Doc]) -> None:
    """Lượt ĐÚNG chạy dở hoàn lượt SAU khi đã vô hiệu → PĐT vẫn phải thấy "bị vô hiệu", không phải "chưa kích hoạt"."""
    name, uid = await make_flagged(db_test, initialPasswordFailures=MAX_INITIAL_FAILURES - 1)
    await login(db_test, name, "doan-sai", ip(), T0)
    await password_service.refund_initial_attempt(db_test, uid)
    user = await db_test["user"].find_one({"_id": uid})
    assert user is not None and account_state(user, T0) == "voided"
    # PĐT đặt lại → trạng thái trở về bình thường
    assert await auth_service.set_password(db_test, str(uid), "MatKhauMoi@9", T0)
    user = await db_test["user"].find_one({"_id": uid})
    assert user is not None and account_state(user, T0) == "active" and "initialPasswordVoided" not in user


async def test_voiding_costs_no_extra_scrypt(db_test: AsyncDatabase[Doc], monkeypatch: pytest.MonkeyPatch) -> None:
    """Lượt thứ 10 không tốn thêm scrypt (~360 ms) — thời gian không tố cáo tài khoản đang bị dò."""
    name, _ = await make_flagged(db_test, initialPasswordFailures=MAX_INITIAL_FAILURES - 1)
    derived = 0
    real = security._derive  # pyright: ignore[reportPrivateUsage]

    def counting(password: str, salt: str) -> bytes:
        nonlocal derived
        derived += 1
        return real(password, salt)

    monkeypatch.setattr(security, "_derive", counting)
    await login(db_test, name, "doan-sai", ip(), T0)
    assert derived == 1
    user = await db_test["user"].find_one({"username": name})
    assert user is not None and account_state(user, T0) == "voided"


async def test_right_password_needs_a_remaining_attempt(db_test: AsyncDatabase[Doc]) -> None:
    """Hết lượt mà băm CHƯA kịp bị thay (khe giữa lượt thứ 10 và lệnh vô hiệu) → mật khẩu ĐÚNG vẫn bị từ chối."""
    name, _ = await make_flagged(db_test, initialPasswordFailures=MAX_INITIAL_FAILURES)
    out = await login(db_test, name, "Zz@05032006", ip(), T0)
    assert out == {"ok": False, "error": WRONG_CREDENTIALS, "code": "INVALID_CREDENTIALS"}


async def test_success_gives_the_attempt_back(db_test: AsyncDatabase[Doc]) -> None:
    """Đăng nhập ĐÚNG không ăn lượt: 15 lần vào rồi ra vẫn chưa bị vô hiệu."""
    name, uid = await make_flagged(db_test)
    for i in range(15):
        assert (await login(db_test, name, "Zz@05032006", ip(), T0 + timedelta(seconds=i)))["ok"], i
    user = await db_test["user"].find_one({"_id": uid})
    assert user is not None and user["initialPasswordFailures"] == 0


async def test_normal_account_is_not_affected(db_test: AsyncDatabase[Doc]) -> None:
    name, uid = await make_normal(db_test)
    now = T0
    for i in range(14):
        out = await login(db_test, name, "sai", ip(), now)
        now += timedelta(minutes=16) if out["code"] == "ACCOUNT_LOCKED" else timedelta(seconds=1)
        assert out["ok"] is False, i
    assert (await login(db_test, name, "BinhThuong@1", ip(), now + timedelta(minutes=16)))["ok"]
    user = await db_test["user"].find_one({"_id": uid})
    assert user is not None and "initialPasswordFailures" not in user


class Counter(monitoring.CommandListener):
    def __init__(self) -> None:
        self.names: list[str] = []

    def started(self, event: monitoring.CommandStartedEvent) -> None:
        self.names.append(event.command_name)

    def succeeded(self, event: monitoring.CommandSucceededEvent) -> None:
        pass

    def failed(self, event: monitoring.CommandFailedEvent) -> None:
        pass


async def test_wrong_login_runs_the_same_commands_for_every_kind_of_account(db_test: AsyncDatabase[Doc]) -> None:
    """Không tồn tại / thường / mật khẩu ban đầu / hết hạn: CÙNG dãy lệnh DB → không dò được loại tài khoản."""
    flagged, _ = await make_flagged(db_test)
    normal, _ = await make_normal(db_test)
    expired, _ = await make_flagged(db_test, initialPasswordExpiresAt=T0 - timedelta(days=1))
    rec = Counter()
    mongo: AsyncMongoClient[Any] = AsyncMongoClient(settings.mongodb_uri, tz_aware=True, event_listeners=[rec])
    seen: dict[str, list[str]] = {}
    try:
        db = mongo[db_test.name]
        await db["user"].find_one({})  # bắt tay kết nối trước khi đếm
        for label, name in (
            ("không có", "zz-khong-ton-tai"),
            ("cờ", flagged),
            ("thường", normal),
            ("hết hạn", expired),
        ):
            rec.names.clear()
            assert (await login(db, name, "sai-mat-khau", ip(), T0))["code"] == "INVALID_CREDENTIALS"
            seen[label] = list(rec.names)
        rec.names.clear()
        assert (await login(db, expired, "Zz@05032006", ip(), T0))["code"] == "INVALID_CREDENTIALS"  # ĐÚNG mật khẩu
        seen["hết hạn, đúng mật khẩu"] = list(rec.names)
    finally:
        await mongo.close()
    assert len({tuple(v) for v in seen.values()}) == 1, seen


async def test_expired_initial_password_looks_like_a_wrong_one(db_test: AsyncDatabase[Doc]) -> None:
    name, uid = await make_flagged(db_test)
    late = T0 + timedelta(days=INITIAL_PASSWORD_DAYS)
    out = await login(db_test, name, "Zz@05032006", ip(), late)
    assert out == {"ok": False, "error": WRONG_CREDENTIALS, "code": "INVALID_CREDENTIALS"}
    assert await db_test["auth_sessions"].count_documents({"userId": uid}) == 0
    # ngay trước hạn vẫn vào được, phiên không quá hạn mật khẩu
    soon = late - timedelta(minutes=10)
    out = await login(db_test, name, "Zz@05032006", ip(), soon)
    assert out["ok"] and datetime.fromisoformat(out["data"]["expiresAt"]) == late


async def test_flagged_session_dies_with_the_password(db_test: AsyncDatabase[Doc]) -> None:
    name, uid = await make_flagged(db_test)
    out = await login(db_test, name, "Zz@05032006", ip(), T0)
    token = out["data"]["token"]
    assert (await me(db_test, token, T0 + timedelta(minutes=29))) is not None
    assert (await me(db_test, token, T0 + timedelta(minutes=31))) is None
    # PĐT rút ngắn hạn (vd. đặt lại) → phiên cờ không sống quá hạn mật khẩu
    await db_test["user"].update_one({"_id": uid}, {"$set": {"initialPasswordExpiresAt": T0 + timedelta(minutes=5)}})
    assert (await me(db_test, token, T0 + timedelta(minutes=6))) is None


# ---------------------------------------------------------------- cờ bắt đổi: chỉ /auth/* mở


async def flagged_api(client: AsyncClient, db: AsyncDatabase[Doc]) -> tuple[Api, ObjectId]:
    name, uid = await make_flagged(db)
    out = await login(db, name, "Zz@05032006", ip(), T0)
    return Api(client, out["data"]["token"], out["data"]["user"]), uid


async def test_flagged_user_reaches_only_auth_routes(
    client: AsyncClient, db_test: AsyncDatabase[Doc], clock: Any
) -> None:
    api, _ = await flagged_api(client, db_test)
    for method, path in (
        ("GET", "/me/profile"),
        ("GET", "/me/notifications"),
        ("POST", "/me/notifications/read"),
        ("GET", "/me/timetable"),
        ("GET", "/me/registration-board"),
        ("POST", "/me/export"),
        ("GET", "/me/assistant/status"),
    ):
        res = await api.raw(method, path, {} if method == "POST" else None)
        assert res.status_code == 403, (path, res.text)
        assert res.json()["code"] == "PASSWORD_CHANGE_REQUIRED", path
    # sai vai trò vẫn là lỗi vai trò (kiểm vai trò TRƯỚC, cờ SAU)
    res = await api.raw("GET", "/admin/students")
    assert (res.status_code, res.json()["code"]) == (403, "FORBIDDEN")
    # /auth/* mở
    assert (await api.raw("GET", "/auth/me")).json()["data"]["mustChangePassword"] is True
    assert (await api.raw("POST", "/auth/logout")).status_code == 200


async def test_first_change_clears_the_flag(client: AsyncClient, db_test: AsyncDatabase[Doc], clock: Any) -> None:
    api, uid = await flagged_api(client, db_test)
    weak = await api.raw(
        "POST", "/auth/change-password", {"currentPassword": "Zz@05032006", "newPassword": "Moi05032006"}
    )
    assert weak.json()["code"] == "WEAK_PASSWORD" and "ngày sinh" in weak.json()["error"]
    res = await api.raw(
        "POST", "/auth/change-password", {"currentPassword": "Zz@05032006", "newPassword": "MatKhauRieng9"}
    )
    data = res.json()["data"]
    assert data["changed"] is True
    user = await db_test["user"].find_one({"_id": uid})
    assert user is not None
    assert user["mustChangePassword"] is False and user["initialPasswordExpiresAt"] is None
    assert user["initialPasswordFailures"] == 0 and user["activatedAt"] == T0 and user["passwordVersion"] == 1
    fresh = Api(client, data["token"], api.actor)
    assert (await fresh.raw("GET", "/me/profile")).status_code == 200
    assert "mustChangePassword" not in (await fresh.raw("GET", "/auth/me")).json()["data"]
    assert (await api.raw("GET", "/auth/me")).status_code == 401  # phiên cờ đã chết
    assert datetime.fromisoformat(data["expiresAt"]) == T0 + timedelta(days=settings.session_ttl_days)


async def test_weak_rules_apply_to_every_later_change(
    client: AsyncClient, db_test: AsyncDatabase[Doc], clock: Any, prefix: str
) -> None:
    name, _ = await make_normal(db_test)
    token = (await login(db_test, name, "BinhThuong@1", ip(), T0))["data"]["token"]
    api = Api(client, token, {"id": "", "name": "", "username": name, "role": "student"})
    for bad in (f"abc{name.upper()}1", "zz@MatKhau12"):
        res = await api.raw("POST", "/auth/change-password", {"currentPassword": "BinhThuong@1", "newPassword": bad})
        assert res.json()["code"] == "WEAK_PASSWORD", bad


async def test_email_never_reaches_audit_or_logs(
    admin: Api,
    db_test: AsyncDatabase[Doc],
    major: ObjectId,
    prefix: str,
    clock: Any,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Hộp "Email & ngày sinh": đọc riêng, sửa riêng, nhật ký không giá trị, trùng email không ghi địa chỉ vào log."""
    caplog.set_level("INFO")  # DEBUG của pymongo in nguyên lệnh — không dùng ở môi trường chạy thật
    codes = [new_code(), new_code()]
    ids = []
    for code in codes:
        res = await admin.call("POST", "/admin/students", student_body(major, code, dateOfBirth="2006-03-05"))
        ids.append(res["data"]["id"])
    path = f"/admin/students/{ids[0]}/contact"
    got = await admin.call("GET", path)
    assert got["data"] == {
        "code": codes[0],
        "fullName": "Sinh Viên Ban Đầu",
        "email": None,  # địa chỉ nội bộ `.local` không hiện
        "dateOfBirth": "2006-03-05",
        "state": "pending",
        "expiresAt": "2030-03-29T02:00:00.000Z",
        "activatedAt": None,
    }
    bi_mat = f"bi.mat.{codes[0]}@truong.example"
    res = await admin.call("PUT", path, {"email": f" {bi_mat.upper()} ", "dateOfBirth": "2006-03-06"})
    assert res["ok"], res
    user = await db_test["user"].find_one({"username": codes[0]})
    assert user is not None and user["email"] == bi_mat and user["dateOfBirth"] == "2006-03-06"
    student = await db_test["students"].find_one({"studentCode": codes[0]})
    assert student is not None and "email" not in student, "email ở `user`, KHÔNG ở hồ sơ"
    log = await db_test["auditlogs"].find_one({"targetId": student["_id"], "metadata.emailChanged": True})
    assert log is not None
    assert log["metadata"] == {"code": codes[0], "emailChanged": True, "dateOfBirthChanged": True}
    note = await db_test["notifications"].find_one({"userId": user["_id"], "type": "account.contact_changed"})
    assert note is not None and bi_mat not in str(note) and "2006" not in str(note)

    # trùng email với người khác
    other = f"/admin/students/{ids[1]}/contact"
    taken = await admin.call("PUT", other, {"email": bi_mat, "dateOfBirth": "2006-03-05"})
    assert taken["code"] == "EMAIL_TAKEN"
    for bad in ("a@khac.example", "khong-phai-email", f"x@{'a' * 250}.example", "a b@truong.example"):
        assert (await admin.raw("PUT", other, {"email": bad, "dateOfBirth": None})).json()["ok"] is False, bad
    # sửa lớp ở form cũ KHÔNG đụng email
    upd = {"fullName": "Sinh Viên Ban Đầu", "className": "24DPM9", "status": "dang-hoc"}
    assert (await admin.call("PUT", f"/admin/students/{ids[0]}", upd))["ok"]
    user = await db_test["user"].find_one({"username": codes[0]})
    assert user is not None and user["email"] == bi_mat
    # danh sách KHÔNG có email / ngày sinh
    listed = await admin.call("GET", f"/admin/students?q={codes[0]}")
    assert bi_mat not in str(listed) and "2006" not in str(listed["data"]["items"])
    # lưu lại y nguyên → không thông báo thừa
    before = await db_test["notifications"].count_documents({"userId": user["_id"]})
    await admin.call("PUT", path, {"email": bi_mat, "dateOfBirth": "2006-03-06"})
    assert await db_test["notifications"].count_documents({"userId": user["_id"]}) == before
    # để trống = trả về địa chỉ nội bộ
    await admin.call("PUT", path, {"email": "", "dateOfBirth": None})
    user = await db_test["user"].find_one({"username": codes[0]})
    assert user is not None and user["email"] == f"{codes[0]}@lotrinh.local" and user["dateOfBirth"] is None
    assert bi_mat not in caplog.text and bi_mat.upper() not in caplog.text
    assert (await admin.raw("GET", f"/admin/students/{ObjectId()}/contact")).json()["code"] == "NOT_FOUND"


async def test_contact_works_for_lecturers(
    admin: Api,
    db_test: AsyncDatabase[Doc],
    faculty: ObjectId,
    prefix: str,
    clock: Any,
) -> None:
    gv = f"zzd{int(str(ObjectId())[-6:], 16) % 10**6:06d}"
    body = {"lecturerCode": gv, "fullName": "Giảng Viên Liên Hệ", "facultyId": str(faculty), "academicTitle": ""}
    lid = (await admin.call("POST", "/admin/lecturers", body))["data"]["id"]
    res = await admin.call("PUT", f"/admin/lecturers/{lid}/contact", {"email": f"{gv}@truong.example"})
    assert res["ok"], res
    got = (await admin.call("GET", f"/admin/lecturers/{lid}/contact"))["data"]
    assert got["email"] == f"{gv}@truong.example" and got["dateOfBirth"] is None
    log = await db_test["auditlogs"].find_one({"metadata.code": gv, "metadata.emailChanged": True})
    assert log is not None and log["targetType"] == "Lecturer"


async def test_birth_date_editable_when_domain_config_changed(
    admin: Api, db_test: AsyncDatabase[Doc], major: ObjectId, prefix: str, clock: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Đổi / bỏ `EDU_EMAIL_DOMAINS` → người ĐANG có email vẫn sửa được ngày sinh (email không đổi: không kiểm miền)."""
    code = new_code()
    email = f"giu.{code}@truong.example"
    res = await admin.call("POST", "/admin/students", student_body(major, code, email=email, dateOfBirth="2006-03-05"))
    path = f"/admin/students/{res['data']['id']}/contact"
    monkeypatch.setattr(settings, "edu_email_domains", "mien-moi.example")
    out = await admin.call("PUT", path, {"email": email, "dateOfBirth": "2006-03-07"})
    assert out == {"ok": True, "data": {"changed": True}}
    user = await db_test["user"].find_one({"username": code})
    assert user is not None and user["email"] == email and user["dateOfBirth"] == "2006-03-07"
    changed = await admin.call("PUT", path, {"email": f"khac.{code}@truong.example", "dateOfBirth": "2006-03-07"})
    assert changed["code"] == "EMAIL_DOMAIN", "email ĐỔI thì vẫn phải đúng miền mới"


async def test_email_field_closed_when_no_domain_configured(
    admin: Api,
    major: ObjectId,
    clock: Any,
) -> None:
    res = await admin.call("POST", "/admin/students", student_body(major, new_code(), email="a@truong.example"))
    assert res["code"] == "EMAIL_DOMAIN"


@pytest.fixture(autouse=True)
async def _no_leftover_locks(db_test: AsyncDatabase[Doc]) -> AsyncIterator[None]:
    yield
    await db_test["loginlocks"].delete_many({"username": {"$regex": "^zz[io]"}})
