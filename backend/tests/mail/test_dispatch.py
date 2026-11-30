"""CỬA GỬI MAIL duy nhất (T11.04): chỉ tới danh sách cho phép, đúng miền, trong hạn mức; không lộ địa chỉ/mã ra log;
kiểm thử không bao giờ mở được kết nối SMTP thật."""

import email
import email.policy
import smtplib
import ssl
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from typing import Any, ClassVar

import pytest
from pydantic import SecretStr, ValidationError
from pymongo.asynchronous.database import AsyncDatabase

from app.core.config import Settings, effective_mail_provider
from app.core.db import Doc
from app.mail import dispatch, smtp
from app.mail.base import Mail, SendError
from app.mail.reset_mail import reset_mail

NOW = datetime(2030, 6, 1, 3, 0, tzinfo=UTC)
OK_TO = "sv.a@truong.example"


def conf(**kw: Any) -> Settings:
    base: dict[str, Any] = {
        "mongodb_uri": "mongodb://localhost/x",
        "_env_file": None,
        "ai_provider": "off",
        "mail_provider": "fake",
        "edu_email_domains": "truong.example",
        "mail_allowed_recipients": f"{OK_TO}, b@truong.example",
        "mail_per_day": 40,
        "payment_provider": "off",  # Gđ 14: conftest ép cổng thanh toán GIẢ + mã/bí mật THỬ (bị chặn trên Vercel)
        "vnpay_tmn_code": "",
        "vnpay_hash_secret": "",
    }
    return Settings(**{**base, **kw})


@pytest.fixture
async def mdb(db_test: AsyncDatabase[Doc]) -> AsyncIterator[AsyncDatabase[Doc]]:
    for col in ("mail_outbox", "usage_counters"):
        await db_test[col].delete_many({})
    yield db_test


def test_network_shield_blocks_smtp() -> None:
    """Tấm chắn conftest: không test nào mở được kết nối SMTP thật (kể cả khi `.env.local` có App Password)."""
    for make in (lambda: smtplib.SMTP("smtp.gmail.com", 587), lambda: smtplib.SMTP_SSL("smtp.gmail.com", 465)):
        with pytest.raises(RuntimeError, match="pytest chặn"):
            make()


async def test_fake_provider_writes_outbox_with_ttl(mdb: AsyncDatabase[Doc]) -> None:
    out = await dispatch.deliver(mdb, Mail(OK_TO, "Tiêu đề", "Nội dung"), NOW, conf())
    assert out == "sent"
    doc = await mdb["mail_outbox"].find_one({"to": OK_TO})
    assert doc is not None and doc["text"] == "Nội dung" and doc["expiresAt"] == NOW + timedelta(hours=1)


@pytest.mark.parametrize(
    "to",
    [
        "c@truong.example",  # đúng miền nhưng ngoài danh sách cho phép
        "sv.a@lotrinh.local",
        "a@khac.example",
        "sv.a@truong.example.evil.example",
        f"{OK_TO}\nBcc: x@evil.example",
        f"{OK_TO}\r\nSubject: y",
        "",
        "khong-phai-email",
    ],
)
async def test_everything_else_is_blocked(mdb: AsyncDatabase[Doc], to: str) -> None:
    s = conf(mail_allowed_recipients=f"{OK_TO},sv.a@lotrinh.local,a@khac.example")
    assert await dispatch.deliver(mdb, Mail(to, "T", "N"), NOW, s) == "blocked"
    assert await mdb["mail_outbox"].count_documents({}) == 0
    assert await mdb["usage_counters"].count_documents({}) == 0, "bị chặn thì không tốn hạn mức ngày"


async def test_off_sends_nothing(mdb: AsyncDatabase[Doc]) -> None:
    assert await dispatch.deliver(mdb, Mail(OK_TO, "T", "N"), NOW, conf(mail_provider="off")) == "blocked"


async def test_case_insensitive_allowlist(mdb: AsyncDatabase[Doc]) -> None:
    s = conf(mail_allowed_recipients=" SV.A@Truong.Example ")
    assert await dispatch.deliver(mdb, Mail("Sv.A@truong.example", "T", "N"), NOW, s) == "sent"


async def test_domain_wildcard_only_for_the_fake_provider(
    mdb: AsyncDatabase[Doc], monkeypatch: pytest.MonkeyPatch
) -> None:
    """`*@miền` tiện cho E2E (mail giả); với SMTP thật thì KHÔNG có ký tự đại diện — không gửi cho cả trường được."""
    s = conf(mail_allowed_recipients="*@truong.example")
    assert await dispatch.deliver(mdb, Mail("bat-ky@truong.example", "T", "N"), NOW, s) == "sent"
    sent: list[Mail] = []

    async def never(_self: Any, mail: Mail) -> None:
        sent.append(mail)

    monkeypatch.setattr(smtp.SmtpMailer, "send", never)
    real = conf(
        mail_provider="smtp",
        mail_smtp_user="u@gmail.example",
        mail_smtp_password=SecretStr("x"),
        mail_allowed_recipients="*@truong.example",
    )
    assert await dispatch.deliver(mdb, Mail("bat-ky@truong.example", "T", "N"), NOW, real) == "blocked"
    assert sent == []


async def test_daily_cap_is_charged_before_sending(mdb: AsyncDatabase[Doc]) -> None:
    s = conf(mail_per_day=2)
    results = [await dispatch.deliver(mdb, Mail(OK_TO, "T", str(i)), NOW, s) for i in range(4)]
    assert results == ["sent", "sent", "blocked", "blocked"]
    assert await mdb["mail_outbox"].count_documents({}) == 2
    assert await dispatch.deliver(mdb, Mail(OK_TO, "T", "mai"), NOW + timedelta(days=1), s) == "sent"


async def test_failure_before_data_is_failed_after_data_counts_as_sent(
    mdb: AsyncDatabase[Doc], monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level("INFO")
    s = conf(mail_provider="smtp", mail_smtp_user="u@gmail.example", mail_smtp_password=SecretStr("App-Pass-Bi-Mat"))

    async def boom_before(_self: Any, _m: Mail) -> None:
        raise SendError("SMTPAuthenticationError", delivered_unknown=False)

    async def boom_after(_self: Any, _m: Mail) -> None:
        raise SendError("SMTPServerDisconnected", delivered_unknown=True)

    monkeypatch.setattr(smtp.SmtpMailer, "send", boom_before)
    assert await dispatch.deliver(mdb, Mail(OK_TO, "T", "ma 12345678"), NOW, s) == "failed"
    monkeypatch.setattr(smtp.SmtpMailer, "send", boom_after)
    assert await dispatch.deliver(mdb, Mail(OK_TO, "T", "ma 12345678"), NOW, s) == "sent", "đã đưa nội dung đi rồi"
    assert "SMTPAuthenticationError" in caplog.text
    for secret in (OK_TO, "12345678", "App-Pass-Bi-Mat", "u@gmail.example"):
        assert secret not in caplog.text, secret


class FakeSmtp:
    """Máy chủ SMTP giả: ghi lại từng bước, có thể hỏng ở 1 bước."""

    log: ClassVar[list[str]] = []
    fail_at = ""

    def __init__(self, host: str, port: int, timeout: float, context: ssl.SSLContext) -> None:
        assert (host, port, timeout) == ("smtp.gmail.com", 465, 10)
        assert context.verify_mode == ssl.CERT_REQUIRED
        self._step("connect")

    def _step(self, name: str) -> None:
        FakeSmtp.log.append(name)
        if FakeSmtp.fail_at == name:
            raise smtplib.SMTPServerDisconnected(name)

    def login(self, _u: str, _p: str) -> None:
        self._step("login")

    def ehlo_or_helo_if_needed(self) -> None:
        pass

    def mail(self, _a: str) -> tuple[int, bytes]:
        self._step("mail")
        return 250, b"ok"

    def rcpt(self, _a: str) -> tuple[int, bytes]:
        self._step("rcpt")
        return (550, b"no such user") if FakeSmtp.fail_at == "rcpt-550" else (250, b"ok")

    def data(self, payload: bytes) -> tuple[int, bytes]:
        FakeSmtp.payload = payload
        self._step("data")
        return (554, b"rejected") if FakeSmtp.fail_at == "data-554" else (250, b"ok")

    def quit(self) -> None:
        self._step("quit")

    def close(self) -> None:
        pass

    payload = b""


@pytest.mark.parametrize(
    ("fail_at", "unknown"),
    [("connect", False), ("login", False), ("mail", False), ("rcpt", False), ("rcpt-550", False), ("data-554", False),
     ("data", True), ("quit", None), ("", None)],
)  # fmt: skip
async def test_smtp_steps(monkeypatch: pytest.MonkeyPatch, fail_at: str, unknown: bool | None) -> None:
    """Lỗi trước DATA / bị từ chối rõ → `failed`; đứt giữa lúc đẩy nội dung → KHÔNG rõ (như đã gửi); quit lỗi → kệ."""
    FakeSmtp.log, FakeSmtp.fail_at = [], fail_at
    monkeypatch.setattr(smtp.smtplib, "SMTP_SSL", FakeSmtp)
    s = conf(mail_provider="smtp", mail_smtp_user="u@gmail.example", mail_smtp_password=SecretStr("x"))
    mailer = smtp.SmtpMailer(s)
    if unknown is None:
        await mailer.send(Mail(OK_TO, "Mã đặt lại", "Nội dung tiếng Việt"))
        assert FakeSmtp.log[:5] == ["connect", "login", "mail", "rcpt", "data"]
        raw = FakeSmtp.payload
        assert f"To: {OK_TO}".encode() in raw and b"Auto-Submitted: auto-generated" in raw
        # SMTP đòi CRLF; `smtplib.data(bytes)` gửi NGUYÊN VĂN (chỉ sửa khi là str) → LF trần bị máy chủ từ chối
        assert raw.count(b"\n") == raw.count(b"\r\n") > 5, "không được có LF trần"
        parsed = email.message_from_bytes(raw, policy=email.policy.default)
        assert parsed.get_content().startswith("Nội dung tiếng Việt") and parsed["Subject"] == "Mã đặt lại"
        return
    with pytest.raises(SendError) as e:
        await mailer.send(Mail(OK_TO, "T", "N"))
    assert e.value.delivered_unknown is unknown


async def test_unencodable_address_is_a_clean_failure(monkeypatch: pytest.MonkeyPatch) -> None:
    """Địa chỉ không mã hóa được → `SendError` chỉ mang tên lỗi (không ném chuỗi lỗi chứa địa chỉ ra log)."""
    FakeSmtp.log, FakeSmtp.fail_at = [], ""
    monkeypatch.setattr(smtp.smtplib, "SMTP_SSL", FakeSmtp)
    s = conf(mail_provider="smtp", mail_smtp_user="u@gmail.example", mail_smtp_password=SecretStr("x"))

    def bad(_self: Any, _mail: Mail) -> Any:
        raise UnicodeEncodeError("ascii", "địa.chỉ@truong.example", 0, 1, "giả")

    monkeypatch.setattr(smtp.SmtpMailer, "_message", bad)
    with pytest.raises(SendError) as e:
        await smtp.SmtpMailer(s).send(Mail(OK_TO, "T", "N"))
    assert str(e.value) == "UnicodeEncodeError" and e.value.delivered_unknown is False


def test_reset_mail_has_no_links_names_or_codes_of_the_student() -> None:
    mail = reset_mail(OK_TO, "12345678", NOW + timedelta(minutes=10))
    text = f"{mail.subject}\n{mail.text}"
    assert "12345678" in mail.text and "12345678" not in mail.subject  # mã không hiện ở thông báo màn hình khóa
    assert "10:10" in mail.text and "01/06/2030" in mail.text  # giờ Việt Nam
    assert "cổng độc lập, không phải trang chính thức của Trường ĐH Nguyễn Tất Thành" in mail.text
    assert "bỏ qua" in mail.text
    for bad in ("http", "www.", "://", "href", "demo", "<", "Ntt.site"):
        assert bad not in mail.text, bad  # tên miền trần bị ứng dụng mail tự biến thành liên kết
    assert "2451010001" not in text


def test_provider_config() -> None:
    assert effective_mail_provider(conf(mail_provider="smtp")) == "off", "thiếu tài khoản/mật khẩu SMTP → tắt"
    full = conf(mail_provider="smtp", mail_smtp_user="u@x.example", mail_smtp_password=SecretStr("App-Pass-Bi-Mat"))
    assert effective_mail_provider(full) == "smtp"
    assert "App-Pass-Bi-Mat" not in repr(full) and "App-Pass-Bi-Mat" not in str(full.model_dump())
    with pytest.raises(ValidationError, match="MAIL_PROVIDER=fake"):
        conf(vercel_env="production")
