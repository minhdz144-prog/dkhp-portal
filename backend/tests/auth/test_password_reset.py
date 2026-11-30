"""QUÊN MẬT KHẨU bằng mã 1 lần qua mail (T11.04). Giờ cố định NĂM 2030 (TTL monitor xóa bản ghi có mốc quá khứ)."""

import asyncio
import inspect
import itertools
import re
import statistics
import time
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from bson import ObjectId
from httpx import AsyncClient
from pymongo import AsyncMongoClient, monitoring
from pymongo.asynchronous.database import AsyncDatabase
from pymongo.errors import OperationFailure

from app.api.deps import get_now
from app.core.config import settings
from app.core.db import Doc
from app.core.security import hash_token
from app.mail import dispatch
from app.main import app
from app.services import auth_service, password_reset_service, password_service, user_admin_service
from app.services.auth_service import login
from app.services.password_reset_service import INVALID_CODE, confirm, flush, request_reset

T0 = datetime(2030, 7, 10, 2, 0, tzinfo=UTC)
OLD, NEW = "MatKhauCu@1", "MatKhauMoi@22"
_n = itertools.count(1)
CODE = re.compile(r"\b(\d{8})\b")


def ip() -> str:
    return f"zz-ip-{ObjectId()}"


@pytest.fixture(autouse=True)
def mail_on(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "edu_email_domains", "truong.example")
    monkeypatch.setattr(settings, "mail_allowed_recipients", "*@truong.example")


@pytest.fixture
async def rdb(db_test: AsyncDatabase[Doc]) -> AsyncIterator[AsyncDatabase[Doc]]:
    for col in ("password_resets", "mail_outbox", "usage_counters"):
        await db_test[col].delete_many({})
    yield db_test
    for col in ("password_resets", "mail_outbox", "usage_counters"):
        await db_test[col].delete_many({})


async def make_user(
    db: AsyncDatabase[Doc], *, role: str = "student", email: str | None = None, **extra: Any
) -> tuple[str, ObjectId, str]:
    n = next(_n)
    name, uid = f"zzr{n:05d}", ObjectId()
    address = email if email is not None else f"{name}@truong.example"
    await db["user"].insert_one(
        {"_id": uid, "name": f"Tên Bí Mật {n}", "email": address, "username": name, "role": role, **extra}
    )
    await auth_service.create_credential(db, uid, OLD, T0)
    return name, uid, address


async def ask(db: AsyncDatabase[Doc], name: str, now: datetime = T0, previous: str | None = None) -> str:
    out = await request_reset(db, name, previous, ip(), now)
    assert out["ok"], out
    return out["data"]["requestId"]


async def code_for(db: AsyncDatabase[Doc], address: str) -> str:
    docs = await db["mail_outbox"].find({"to": address}).sort("_id", -1).to_list(1)
    assert docs, "chưa có mail nào"
    m = CODE.search(docs[0]["text"])
    assert m is not None
    return m.group(1)


async def issued(db: AsyncDatabase[Doc], name: str, address: str, now: datetime = T0) -> tuple[str, str]:
    """Yêu cầu + gửi mail → (mã yêu cầu, mã 8 số)."""
    rid = await ask(db, name, now)
    await flush(db, rid, now)
    return rid, await code_for(db, address)


def wrong(code: str) -> str:
    return f"{(int(code) + 1) % 10**8:08d}"


# ---------------------------------------------------------------- luồng đúng


async def test_happy_path(rdb: AsyncDatabase[Doc]) -> None:
    name, uid, address = await make_user(
        rdb,
        mustChangePassword=True,
        initialPasswordExpiresAt=T0 - timedelta(days=1),  # mật khẩu ban đầu đã hết hạn: quên mật khẩu vẫn cứu được
        initialPasswordFailures=10,
        passwordVersion=2,
        dateOfBirth="2006-03-05",
    )
    await rdb["auth_sessions"].insert_one(
        {
            "tokenHash": f"zz-{uid}",
            "userId": uid,
            "createdAt": T0,
            "expiresAt": T0 + timedelta(days=1),
            "passwordVersion": 2,
        }
    )
    await rdb["loginlocks"].insert_one({"username": name, "failedCount": 5, "lastFailedAt": T0})
    rid = await ask(rdb, name)
    assert await rdb["mail_outbox"].count_documents({}) == 0, "mail chỉ gửi ở bước flush, sau khi đã trả lời"
    await flush(rdb, rid, T0)
    code = await code_for(rdb, address)
    doc = await rdb["password_resets"].find_one({"requestHash": hash_token(rid)})
    assert doc is not None and doc["status"] == "sent"
    assert doc["expiresAt"] == T0 + timedelta(minutes=10) and doc["purgeAt"] == T0 + timedelta(hours=24)
    stored = str(doc)
    for secret in (code, rid, address, "ip"):
        assert secret not in stored or secret == "ip", secret
    assert "ip" not in doc, "không lưu IP"

    out = await confirm(rdb, rid, code, NEW, ip(), T0 + timedelta(minutes=9))
    assert out == {"ok": True, "data": {"changed": True}}
    user = await rdb["user"].find_one({"_id": uid})
    assert user is not None
    assert user["mustChangePassword"] is False and user["initialPasswordExpiresAt"] is None
    assert user["initialPasswordFailures"] == 0 and user["passwordVersion"] == 3
    assert await rdb["auth_sessions"].count_documents({"userId": uid}) == 0, "mọi phiên bị thu hồi"
    assert await rdb["loginlocks"].count_documents({"username": name}) == 0, "khóa tạm được gỡ"
    assert (await login(rdb, name, NEW, ip(), T0))["ok"]
    assert (await login(rdb, name, OLD, ip(), T0))["ok"] is False
    doc = await rdb["password_resets"].find_one({"requestHash": hash_token(rid)})
    assert doc is not None and doc["status"] == "used"
    log = await rdb["auditlogs"].find_one({"actorId": uid, "action": "account.password_reset_self"})
    assert log is not None and log["actorRole"] == "student" and log["metadata"] == {}
    note = await rdb["notifications"].find_one({"userId": uid, "type": "account.password_reset"})
    assert note is not None
    for where in (str(log), str(note)):
        for secret in (code, rid, address, NEW):
            assert secret not in where
    # dùng lại lần 2 → như mã sai
    assert await confirm(rdb, rid, code, "MatKhauKhac@3", ip(), T0) == INVALID_CODE


async def test_lecturer_can_reset_admin_cannot(rdb: AsyncDatabase[Doc]) -> None:
    gv, _, gv_mail = await make_user(rdb, role="lecturer")
    rid, code = await issued(rdb, gv, gv_mail)
    assert (await confirm(rdb, rid, code, NEW, ip(), T0))["ok"]
    pdt, _, pdt_mail = await make_user(rdb, role="admin")
    rid = await ask(rdb, pdt)
    await flush(rdb, rid, T0)
    assert await rdb["mail_outbox"].count_documents({"to": pdt_mail}) == 0
    doc = await rdb["password_resets"].find_one({"requestHash": hash_token(rid)})
    assert doc is not None and doc["status"] == "decoy" and doc["userId"] is None


async def test_disabled_when_mail_is_off(rdb: AsyncDatabase[Doc], monkeypatch: pytest.MonkeyPatch) -> None:
    """Backend không gửi mail mà trang vẫn bật → nói thật là đang tắt, không giả vờ "đã gửi" (RT13)."""
    monkeypatch.setattr(settings, "mail_provider", "off")
    name, _, _ = await make_user(rdb)
    out = await request_reset(rdb, name, None, ip(), T0)
    assert out["ok"] is False and out["code"] == "RESET_DISABLED"
    assert await rdb["password_resets"].count_documents({}) == 0


# ---------------------------------------------------------------- RT2 / RT14: cùng số lệnh, cùng chữ


class Counter(monitoring.CommandListener):
    def __init__(self) -> None:
        self.names: list[str] = []

    def started(self, event: monitoring.CommandStartedEvent) -> None:
        self.names.append(event.command_name)

    def succeeded(self, event: monitoring.CommandSucceededEvent) -> None:
        pass

    def failed(self, event: monitoring.CommandFailedEvent) -> None:
        pass


async def test_both_steps_run_the_same_commands_for_every_kind_of_account(rdb: AsyncDatabase[Doc]) -> None:
    rec = Counter()
    mongo: AsyncMongoClient[Any] = AsyncMongoClient(settings.mongodb_uri, tz_aware=True, event_listeners=[rec])
    step1: dict[str, tuple[str, ...]] = {}
    bodies: list[Any] = []
    step2: dict[str, tuple[str, ...]] = {}
    try:
        db = mongo[rdb.name]
        await db["user"].find_one({})
        real, _, real_mail = await make_user(rdb)
        local, _, _ = await make_user(rdb, email="a.zz@lotrinh.local")
        foreign, _, _ = await make_user(rdb, email="a.zz@khac.example")
        boss, _, _ = await make_user(rdb, role="admin")
        limited, _, _ = await make_user(rdb)
        for _ in range(3):
            await ask(rdb, limited)
        cases = {
            "thật": real,
            "không có": "zz-khong-ton-tai",
            "không mail": local,
            "mail ngoài miền": foreign,
            "PĐT": boss,
            "quá hạn mức": limited,
        }
        rids: dict[str, str] = {}
        for label, name in cases.items():
            rec.names.clear()
            out = await request_reset(db, name, None, ip(), T0)
            step1[label] = tuple(rec.names)
            assert set(out["data"]) == {"requestId"}
            rids[label] = out["data"].pop("requestId")
            bodies.append(out)
        await flush(rdb, rids["thật"], T0)
        code = await code_for(rdb, real_mail)
        used_name, _, used_mail = await make_user(rdb)
        used_rid, used_code = await issued(rdb, used_name, used_mail)
        assert (await confirm(rdb, used_rid, used_code, NEW, ip(), T0))["ok"]
        tries = {
            "mã sai": (rids["thật"], wrong(code)),
            "mã giả (decoy)": (rids["không có"], "12345678"),
            "không tồn tại": ("khong-co-yeu-cau-nao", "12345678"),
            "đã dùng": (used_rid, used_code),
        }
        answers: list[Any] = []
        for label, (rid, c) in tries.items():
            rec.names.clear()
            answers.append(await confirm(db, rid, c, NEW, ip(), T0))
            step2[label] = tuple(rec.names)
    finally:
        await mongo.close()
    assert len(set(step1.values())) == 1, step1
    assert all(b == bodies[0] for b in bodies), bodies
    assert len(set(step2.values())) == 1, step2
    assert all(a == INVALID_CODE for a in answers), answers


async def test_request_latency_does_not_reveal_the_account(rdb: AsyncDatabase[Doc]) -> None:
    """Không chỉ số lệnh: đo ĐỘ TRỄ trung vị, đo xen kẽ; mạng chập chờn → đo lại tối đa 3 lượt mới kết luận."""
    real, _, _ = await make_user(rdb)
    spread = 1.0
    for _ in range(3):
        samples: dict[str, list[float]] = {"thật": [], "không có": []}
        for i in range(15):
            for label, name in (("thật", real), ("không có", f"zz-khong-co-{i}")):
                await rdb["usage_counters"].delete_many({})
                start = time.perf_counter()
                await request_reset(rdb, name, None, ip(), T0)
                samples[label].append(time.perf_counter() - start)
        a, b = (statistics.median(v) for v in samples.values())
        spread = abs(a - b) / max(a, b)
        if spread < 0.2:
            break
    assert spread < 0.2, f"chênh {spread:.0%}"


# ---------------------------------------------------------------- mã: 5 lần thử, 10 phút, 1 lần dùng


async def test_five_wrong_codes_then_the_right_one_fails_too(rdb: AsyncDatabase[Doc]) -> None:
    name, _, address = await make_user(rdb)
    rid, code = await issued(rdb, name, address)
    for _ in range(5):
        assert await confirm(rdb, rid, wrong(code), NEW, ip(), T0) == INVALID_CODE
    assert await confirm(rdb, rid, code, NEW, ip(), T0) == INVALID_CODE
    assert (await login(rdb, name, OLD, ip(), T0))["ok"], "mật khẩu cũ vẫn dùng được"


async def test_four_wrong_codes_leave_one_try(rdb: AsyncDatabase[Doc]) -> None:
    name, _, address = await make_user(rdb)
    rid, code = await issued(rdb, name, address)
    for _ in range(4):
        await confirm(rdb, rid, wrong(code), NEW, ip(), T0)
    assert (await confirm(rdb, rid, code, NEW, ip(), T0))["ok"]


async def test_twenty_parallel_wrong_codes_never_get_more_than_five_tries(rdb: AsyncDatabase[Doc]) -> None:
    name, _, address = await make_user(rdb)
    rid, code = await issued(rdb, name, address)
    results = await asyncio.gather(*(confirm(rdb, rid, wrong(code), NEW, ip(), T0) for _ in range(20)))
    assert all(r == INVALID_CODE for r in results)
    doc = await rdb["password_resets"].find_one({"requestHash": hash_token(rid)})
    assert doc is not None and doc["attempts"] == 20, "mỗi lượt được đếm nguyên tử (đếm-rồi-ghi mất cập nhật)"
    assert await confirm(rdb, rid, code, NEW, ip(), T0) == INVALID_CODE, "lượt thứ 21: mã đúng cũng hỏng"


async def test_two_parallel_right_codes_only_one_wins(rdb: AsyncDatabase[Doc]) -> None:
    name, uid, address = await make_user(rdb)
    rid, code = await issued(rdb, name, address)
    results = await asyncio.gather(*(confirm(rdb, rid, code, f"MatKhau@{i}abc", ip(), T0) for i in range(2)))
    assert sorted(r["ok"] for r in results) == [False, True], results
    user = await rdb["user"].find_one({"_id": uid})
    assert user is not None and user["passwordVersion"] == 1, "ghi mật khẩu đúng 1 lần"


async def test_code_expires_after_ten_minutes(rdb: AsyncDatabase[Doc]) -> None:
    name, _, address = await make_user(rdb)
    rid, code = await issued(rdb, name, address)
    assert await confirm(rdb, rid, code, NEW, ip(), T0 + timedelta(minutes=10)) == INVALID_CODE


async def test_code_belongs_to_its_request(rdb: AsyncDatabase[Doc]) -> None:
    """Mã của A không dùng được với yêu cầu của B."""
    a, _, a_mail = await make_user(rdb)
    b, _, b_mail = await make_user(rdb)
    rid_a, code_a = await issued(rdb, a, a_mail)
    rid_b, code_b = await issued(rdb, b, b_mail)
    if code_a != code_b:
        assert await confirm(rdb, rid_b, code_a, NEW, ip(), T0) == INVALID_CODE
    assert (await confirm(rdb, rid_a, code_a, NEW, ip(), T0))["ok"]


async def test_weak_password_gives_the_try_back_up_to_five_times(rdb: AsyncDatabase[Doc]) -> None:
    name, _, address = await make_user(rdb, dateOfBirth="2006-03-05")
    rid, code = await issued(rdb, name, address)
    for _ in range(3):
        out = await confirm(rdb, rid, code, "Abc05032006", ip(), T0)
        assert out["code"] == "WEAK_PASSWORD" and "ngày sinh" in out["error"]
    doc = await rdb["password_resets"].find_one({"requestHash": hash_token(rid)})
    assert doc is not None and (doc["attempts"], doc["weakTries"], doc["status"]) == (0, 3, "sent")
    for _ in range(4):
        await confirm(rdb, rid, wrong(code), NEW, ip(), T0)
    assert (await confirm(rdb, rid, code, NEW, ip(), T0))["ok"], "mã vẫn còn nguyên sau khi mật khẩu bị chê"

    # không hoàn lượt vô hạn: sau 5 lần chê, lần sau ăn lượt thật
    other, _, other_mail = await make_user(rdb, dateOfBirth="2006-03-05")
    rid, code = await issued(rdb, other, other_mail)
    for _ in range(10):
        assert (await confirm(rdb, rid, code, "Abc05032006", ip(), T0))["code"] == "WEAK_PASSWORD"
    assert await confirm(rdb, rid, code, NEW, ip(), T0) == INVALID_CODE


# ---------------------------------------------------------------- RT4: thay mã, spam, gửi dở


async def test_strangers_cannot_kill_my_code(rdb: AsyncDatabase[Doc]) -> None:
    """Người lạ yêu cầu liên tục cho tài khoản của mình (kể cả bịa `previous`) → mã đang có VẪN dùng được."""
    name, _, address = await make_user(rdb)
    rid, code = await issued(rdb, name, address)
    for i in range(5):
        stranger = await ask(rdb, name, T0 + timedelta(seconds=i), previous="bia-ra-mot-ma-yeu-cau")
        await flush(rdb, stranger, T0 + timedelta(seconds=i))
    assert (await confirm(rdb, rid, code, NEW, ip(), T0 + timedelta(minutes=5)))["ok"]


async def test_resend_replaces_only_my_own_code(rdb: AsyncDatabase[Doc]) -> None:
    name, _, address = await make_user(rdb)
    first, code1 = await issued(rdb, name, address)
    second = await ask(rdb, name, T0 + timedelta(minutes=1), previous=first)
    await flush(rdb, second, T0 + timedelta(minutes=1))
    code2 = await code_for(rdb, address)
    assert await confirm(rdb, first, code1, NEW, ip(), T0 + timedelta(minutes=2)) == INVALID_CODE, "mã cũ bị thay"
    assert (await confirm(rdb, second, code2, NEW, ip(), T0 + timedelta(minutes=2)))["ok"]


async def test_previous_of_another_account_is_ignored(rdb: AsyncDatabase[Doc]) -> None:
    victim, _, v_mail = await make_user(rdb)
    attacker, _, _ = await make_user(rdb)
    rid, code = await issued(rdb, victim, v_mail)
    other = await ask(rdb, attacker, previous=rid)  # biết mã yêu cầu nhưng xin cho tài khoản KHÁC
    await flush(rdb, other, T0)  # thư của kẻ phá ĐÃ đi — vẫn không được thay mã của nạn nhân
    sent = await rdb["password_resets"].find_one({"requestHash": hash_token(other)})
    assert sent is not None and sent["status"] == "sent"
    assert (await confirm(rdb, rid, code, NEW, ip(), T0))["ok"]


async def test_limited_resend_does_not_kill_the_current_code(rdb: AsyncDatabase[Doc]) -> None:
    name, _, address = await make_user(rdb)
    rid, code = await issued(rdb, name, address)
    for _ in range(2):
        await ask(rdb, name)
    blocked = await ask(rdb, name, previous=rid)  # lượt thứ 4 trong giờ → bị chặn
    await flush(rdb, blocked, T0)
    doc = await rdb["password_resets"].find_one({"requestHash": hash_token(blocked)})
    assert doc is not None and doc["status"] == "limited"
    # Đúng cách FORM làm: giao diện đã chuyển sang mã yêu cầu MỚI → thử mã mới, không được thì thử mã yêu cầu trước
    assert await confirm(rdb, blocked, code, NEW, ip(), T0) == INVALID_CODE
    assert (await confirm(rdb, rid, code, NEW, ip(), T0))["ok"]


@pytest.mark.parametrize("outcome", ["failed", "blocked"])
async def test_resend_that_never_leaves_keeps_the_old_code(
    rdb: AsyncDatabase[Doc], monkeypatch: pytest.MonkeyPatch, outcome: str
) -> None:
    """Thư mới KHÔNG đi được (hết 40 thư/ngày, SMTP lỗi) hoặc flush chưa chạy → mã cũ vẫn phải dùng được."""
    name, _, address = await make_user(rdb)
    rid, code = await issued(rdb, name, address)
    second = await ask(rdb, name, T0 + timedelta(minutes=1), previous=rid)  # flush CHƯA chạy
    doc = await rdb["password_resets"].find_one({"requestHash": hash_token(rid)})
    assert doc is not None and doc["status"] == "sent", "chưa gửi được thư mới thì chưa được hủy mã cũ"

    async def fixed(*_a: Any, **_k: Any) -> str:
        return outcome

    monkeypatch.setattr(dispatch, "deliver", fixed)
    await flush(rdb, second, T0 + timedelta(minutes=1))
    assert (await confirm(rdb, rid, code, NEW, ip(), T0 + timedelta(minutes=2)))["ok"]


async def test_two_flushes_send_one_mail(rdb: AsyncDatabase[Doc]) -> None:
    name, _, address = await make_user(rdb)
    rid = await ask(rdb, name)
    await asyncio.gather(*(flush(rdb, rid, T0) for _ in range(5)))
    assert await rdb["mail_outbox"].count_documents({"to": address}) == 1


async def test_crash_between_smtp_and_status_keeps_the_mailed_code_usable(
    rdb: AsyncDatabase[Doc], monkeypatch: pytest.MonkeyPatch
) -> None:
    name, _, address = await make_user(rdb)
    rid = await ask(rdb, name)
    real = dispatch.deliver

    async def send_then_die(*args: Any, **kw: Any) -> Any:
        await real(*args, **kw)
        raise RuntimeError("máy chủ chết ngay sau khi mail đi")

    monkeypatch.setattr(dispatch, "deliver", send_then_die)
    with pytest.raises(RuntimeError):
        await flush(rdb, rid, T0)
    monkeypatch.undo()
    doc = await rdb["password_resets"].find_one({"requestHash": hash_token(rid)})
    assert doc is not None and doc["status"] == "sending"
    assert (await confirm(rdb, rid, await code_for(rdb, address), NEW, ip(), T0))["ok"]


async def test_blocked_or_failed_mail_closes_the_request(
    rdb: AsyncDatabase[Doc], monkeypatch: pytest.MonkeyPatch
) -> None:
    name, _, _ = await make_user(rdb)
    for outcome in ("failed", "blocked"):
        rid = await ask(rdb, name)

        async def fixed(*_a: Any, _o: str = outcome, **_k: Any) -> str:
            return _o

        monkeypatch.setattr(dispatch, "deliver", fixed)
        await flush(rdb, rid, T0)
        doc = await rdb["password_resets"].find_one({"requestHash": hash_token(rid)})
        assert doc is not None and doc["status"] == "failed", outcome


async def test_mail_goes_to_the_address_at_send_time(rdb: AsyncDatabase[Doc]) -> None:
    """PĐT đổi email giữa lúc yêu cầu và lúc gửi → không gửi tới địa chỉ cũ."""
    name, uid, old_mail = await make_user(rdb)
    rid = await ask(rdb, name)
    await rdb["user"].update_one({"_id": uid}, {"$set": {"email": f"moi.{name}@truong.example"}})
    await flush(rdb, rid, T0)
    assert await rdb["mail_outbox"].count_documents({"to": old_mail}) == 0
    assert await rdb["mail_outbox"].count_documents({"to": f"moi.{name}@truong.example"}) == 1


# ---------------------------------------------------------------- hạn mức (RT8)


async def test_account_limits_are_silent(rdb: AsyncDatabase[Doc]) -> None:
    name, _, address = await make_user(rdb)
    for i in range(6):
        rid = await ask(rdb, name, T0 + timedelta(minutes=i))
        await flush(rdb, rid, T0 + timedelta(minutes=i))
    assert await rdb["mail_outbox"].count_documents({"to": address}) == 3, "3 mã/giờ"
    for h in range(1, 5):
        rid = await ask(rdb, name, T0 + timedelta(hours=h))
        await flush(rdb, rid, T0 + timedelta(hours=h))
    assert await rdb["mail_outbox"].count_documents({"to": address}) == 5, (
        "5 mã/ngày; lượt bị chặn theo giờ không ăn lượt ngày"
    )
    rid = await ask(rdb, name, T0 + timedelta(days=1))
    await flush(rdb, rid, T0 + timedelta(days=1))
    assert await rdb["mail_outbox"].count_documents({"to": address}) == 6, "hôm sau lại được"


async def test_many_ips_cannot_beat_the_account_counter(rdb: AsyncDatabase[Doc]) -> None:
    name, _, address = await make_user(rdb)
    rids = await asyncio.gather(*(ask(rdb, name.upper() if i % 2 else f" {name} ") for i in range(30)))
    for rid in rids:
        await flush(rdb, rid, T0)
    assert await rdb["mail_outbox"].count_documents({"to": address}) == 3


async def test_ip_limits_are_explicit(rdb: AsyncDatabase[Doc]) -> None:
    here = ip()
    codes = [(await request_reset(rdb, f"zz-ai-do-{i}", None, here, T0)).get("code") for i in range(31)]
    assert codes[:30] == [None] * 30 and codes[30] == "RATE_LIMITED"
    assert (await request_reset(rdb, "zz-ai-do", None, ip(), T0))["ok"], "IP khác không bị ảnh hưởng"
    there = ip()
    out = [(await confirm(rdb, "khong-co", "12345678", NEW, there, T0)).get("code") for _ in range(21)]
    assert out[:20] == ["RESET_INVALID"] * 20 and out[20] == "RATE_LIMITED"


async def test_typed_login_code_is_never_stored_in_clear(rdb: AsyncDatabase[Doc]) -> None:
    """Gõ nhầm MẬT KHẨU vào ô mã đăng nhập → không được nằm rõ ở bất cứ đâu trong DB."""
    typed = "MatKhauGoNham@123"
    rid = await ask(rdb, typed)
    await flush(rdb, rid, T0)
    for col in ("password_resets", "usage_counters", "mail_outbox"):
        dump = str(await rdb[col].find({}).to_list()).lower()
        assert typed.lower() not in dump, col


async def test_counters_expire_soon_and_ip_lives_only_there(rdb: AsyncDatabase[Doc]) -> None:
    here = ip()
    name, _, _ = await make_user(rdb)
    await request_reset(rdb, name, None, here, T0)
    await confirm(rdb, "khong-co", "12345678", NEW, here, T0)
    docs = await rdb["usage_counters"].find({"_id": {"$regex": here}}).to_list()
    assert len(docs) == 2
    assert all(d["expiresAt"] <= T0 + timedelta(minutes=20) for d in docs), "IP tự xóa sau tối đa 20 phút"
    assert here not in str(await rdb["password_resets"].find({}).to_list())


# ---------------------------------------------------------------- hủy mã khi mật khẩu / email đổi bằng đường khác


async def test_admin_reset_and_email_change_cancel_the_code(rdb: AsyncDatabase[Doc]) -> None:
    actor: Any = {"id": str(ObjectId()), "name": "PĐT", "username": "zzpdt", "role": "admin"}

    async def student(uid: ObjectId, name: str) -> ObjectId:
        return (
            await rdb["students"].insert_one(
                {"userId": uid, "studentCode": name, "fullName": name, "majorId": ObjectId(), "cohort": 2024}
            )
        ).inserted_id

    name, uid, address = await make_user(rdb)
    sid = await student(uid, name)
    rid, code = await issued(rdb, name, address)
    assert (await user_admin_service.reset_password(rdb, "student", str(sid), actor, T0))["ok"]
    assert await confirm(rdb, rid, code, NEW, ip(), T0) == INVALID_CODE

    name, uid, address = await make_user(rdb)
    sid = await student(uid, name)
    rid, code = await issued(rdb, name, address)
    from app.schemas.admin import ContactInput

    body = ContactInput(email=f"khac.{name}@truong.example", dateOfBirth=None)
    assert (await user_admin_service.update_contact(rdb, "student", str(sid), body, actor, T0))["ok"]
    assert await confirm(rdb, rid, code, NEW, ip(), T0) == INVALID_CODE

    name, uid, address = await make_user(rdb)
    rid, code = await issued(rdb, name, address)
    me_: Any = {"id": str(uid), "name": name, "username": name, "role": "student"}
    assert (await auth_service.change_password(rdb, me_, OLD, "TuDoi@12345", T0))["ok"]
    assert await confirm(rdb, rid, code, NEW, ip(), T0) == INVALID_CODE


async def test_using_one_code_cancels_the_others(rdb: AsyncDatabase[Doc]) -> None:
    name, _, address = await make_user(rdb)
    rid1, code1 = await issued(rdb, name, address)
    rid2, code2 = await issued(rdb, name, address, T0 + timedelta(minutes=1))
    assert (await confirm(rdb, rid2, code2, NEW, ip(), T0 + timedelta(minutes=2)))["ok"]
    assert await confirm(rdb, rid1, code1, "MatKhauKhac@3", ip(), T0 + timedelta(minutes=2)) == INVALID_CODE


async def test_transient_transaction_error_writes_once(
    rdb: AsyncDatabase[Doc], monkeypatch: pytest.MonkeyPatch
) -> None:
    name, uid, address = await make_user(rdb)
    rid, code = await issued(rdb, name, address)
    real = password_service._clear_sessions  # pyright: ignore[reportPrivateUsage]
    calls = 0

    async def flaky(*args: Any) -> None:
        nonlocal calls
        calls += 1
        if calls == 1:
            raise OperationFailure("giả", 112, {"errorLabels": ["TransientTransactionError"]})
        await real(*args)

    monkeypatch.setattr(password_service, "_clear_sessions", flaky)
    assert (await confirm(rdb, rid, code, NEW, ip(), T0))["ok"]
    assert calls == 2
    user = await rdb["user"].find_one({"_id": uid})
    assert user is not None and user["passwordVersion"] == 1
    assert await rdb["auditlogs"].count_documents({"actorId": uid, "action": "account.password_reset_self"}) == 1
    assert await rdb["notifications"].count_documents({"userId": uid}) == 1


# ---------------------------------------------------------------- HTTP: khóa nội bộ, kiểm đầu vào, log


async def test_http_contract(
    client: AsyncClient, anon_client: AsyncClient, rdb: AsyncDatabase[Doc], caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level("INFO")
    app.dependency_overrides[get_now] = lambda: T0
    try:
        for path in ("request", "flush", "confirm"):
            assert (await anon_client.post(f"/auth/password-reset/{path}", json={})).status_code == 403, path
        name, _, address = await make_user(rdb)
        head = {"X-Client-IP": ip()}
        res = await client.post("/auth/password-reset/request", json={"username": f" {name.upper()} "}, headers=head)
        assert res.status_code == 200 and res.json()["ok"]
        rid = res.json()["data"]["requestId"]
        assert len(rid) >= 32
        flushed = await client.post("/auth/password-reset/flush", json={"requestId": rid})
        assert flushed.json() == {"ok": True, "data": None}, "flush không tiết lộ đã gửi hay không"
        code = await code_for(rdb, address)
        # mật khẩu không đạt luật chung → 422 TRƯỚC khi đụng lượt thử
        for bad in ("ngan1", "toanchucai", "12345678"):
            body = {"requestId": rid, "code": code, "newPassword": bad}
            assert (await client.post("/auth/password-reset/confirm", json=body, headers=head)).status_code == 422
        doc = await rdb["password_resets"].find_one({"requestHash": hash_token(rid)})
        assert doc is not None and doc["attempts"] == 0
        for bad_code in ("1234567", "123456789", "abcdefgh", ""):
            body = {"requestId": rid, "code": bad_code, "newPassword": NEW}
            res = await client.post("/auth/password-reset/confirm", json=body, headers=head)
            assert res.status_code == 422, bad_code
        body = {"requestId": rid, "code": code, "newPassword": NEW}
        res = await client.post("/auth/password-reset/confirm", json=body, headers=head)
        assert res.json() == {"ok": True, "data": {"changed": True}}
        for secret in (address, code, rid, NEW):
            assert secret not in caplog.text, "log không có địa chỉ / mã / mật khẩu"
    finally:
        app.dependency_overrides.pop(get_now, None)


def test_account_key_is_keyed() -> None:
    """Mã SV chỉ 10 chữ số: băm KHÔNG khóa thì ai có DB dò hết trong vài phút → phải là HMAC với khóa máy chủ."""
    a = password_reset_service.account_key(" 2451010001 ")
    assert a == password_reset_service.account_key("2451010001") and len(a) == 64
    old = settings.internal_api_key
    try:
        settings.internal_api_key = "khoa-khac"
        assert password_reset_service.account_key("2451010001") != a, "đổi khóa mà băm không đổi = băm không khóa"
    finally:
        settings.internal_api_key = old


def test_code_is_compared_in_constant_time() -> None:
    source = inspect.getsource(password_reset_service.confirm)
    assert "hmac.compare_digest(" in source
    assert not re.search(r"(==|!=)\s*\(?(doc|_code_hash)", source), "không so băm bằng =="


def test_hmac_key_is_bound_to_context_and_request() -> None:
    """HMAC có nhãn ngữ cảnh + mã yêu cầu: cùng mã 8 số ở 2 yêu cầu → 2 băm khác nhau (lộ DB không dò chung được)."""
    a = password_reset_service._code_hash("rh-1", "12345678")  # pyright: ignore[reportPrivateUsage]
    b = password_reset_service._code_hash("rh-2", "12345678")  # pyright: ignore[reportPrivateUsage]
    assert a != b and len(a) == 64 and "12345678" not in a
