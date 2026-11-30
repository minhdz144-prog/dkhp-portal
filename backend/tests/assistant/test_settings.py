"""Cấu hình Trợ lý AI: chế độ hiệu lực, chặn AI giả trên production, không lộ khóa."""

import pytest
from pydantic import SecretStr, ValidationError

from app.core.config import Settings, effective_ai_provider

# conftest ép AI/mail giả qua biến môi trường → ghi rõ "off" để ca vercel_env chỉ kiểm đúng điều nó nói
BASE = {
    "mongodb_uri": "mongodb://localhost/x",
    "_env_file": None,
    "ai_provider": "off",
    "mail_provider": "off",
    "public_randomness": "off",  # Gđ 12: conftest ép số ngẫu nhiên công cộng GIẢ
    "payment_provider": "off",  # Gđ 14: conftest ép cổng thanh toán GIẢ + mã/bí mật THỬ (bị chặn trên Vercel)
    "vnpay_tmn_code": "",
    "vnpay_hash_secret": "",
}


def make(**kw: object) -> Settings:
    return Settings(**{**BASE, **kw})  # type: ignore[arg-type]


def test_gemini_without_key_is_off() -> None:
    assert effective_ai_provider(make(ai_provider="gemini", gemini_api_key=SecretStr(""))) == "off"


def test_gemini_with_key_is_gemini() -> None:
    assert effective_ai_provider(make(ai_provider="gemini", gemini_api_key=SecretStr("k"))) == "gemini"


def test_default_is_off() -> None:
    s = Settings(mongodb_uri="mongodb://localhost/x", _env_file=None, ai_provider="off")  # type: ignore[call-arg]
    assert effective_ai_provider(s) == "off"


def test_fake_refused_on_production() -> None:
    with pytest.raises(ValidationError, match="production"):
        make(ai_provider="fake", vercel_env="production")


def test_fake_allowed_on_preview() -> None:
    assert make(ai_provider="fake", vercel_env="preview").ai_provider == "fake"


@pytest.mark.parametrize("env", ["production", "preview", "development"])
def test_test_doubles_refused_on_vercel(env: str) -> None:
    """Gđ 11: mail giả (mã nằm trong DB) + tiền tố kiểm thử (nằm trong mã nguồn) không được chạy trên Vercel."""
    with pytest.raises(ValidationError, match="MAIL_PROVIDER=fake"):
        make(mail_provider="fake", vercel_env=env)
    with pytest.raises(ValidationError, match="DEFAULT_PASSWORD_PREFIX"):
        make(default_password_prefix="E2e@", vercel_env=env)
    # Gđ 12: số ngẫu nhiên công cộng giả (đoán trước được) → bốc thăm trên Vercel mất ý nghĩa
    with pytest.raises(ValidationError, match="PUBLIC_RANDOMNESS=fake"):
        make(public_randomness="fake", vercel_env=env)
    assert make(public_randomness="drand", vercel_env=env).public_randomness == "drand"


def test_email_domains_are_normalised() -> None:
    assert make(edu_email_domains=" @Truong.EXAMPLE, b.example ,, ").email_domains == {"truong.example", "b.example"}
    assert make(edu_email_domains="").email_domains == frozenset()


def test_prefix_with_spaces_refused() -> None:
    with pytest.raises(ValidationError, match="khoảng trắng"):
        make(default_password_prefix="Abc@ ")


def test_repr_does_not_leak_key() -> None:
    s = make(ai_provider="gemini", gemini_api_key=SecretStr("AIzaBI-MAT-123"))
    assert "AIzaBI-MAT-123" not in repr(s)
    assert "AIzaBI-MAT-123" not in str(s.model_dump())


def test_limits_overridable_from_env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AI_USER_PER_DAY", "1000")
    monkeypatch.setenv("AI_GLOBAL_CALLS_PER_MINUTE", "100000")
    s = make()
    assert s.ai_user_per_day == 1000
    assert s.ai_global_calls_per_minute == 100000


def test_defaults_follow_real_quota() -> None:
    # Mặc định theo hạn mức thật đo 21/11/2026 (80% của 15 RPM · 500 RPD)
    s = make()
    assert (s.ai_user_per_minute, s.ai_user_per_day) == (5, 30)
    assert (s.ai_global_calls_per_minute, s.ai_global_calls_per_day) == (12, 400)
    assert (s.ai_retention_days, s.ai_max_model_calls, s.ai_lock_ttl_s) == (180, 4, 90)
    assert s.ai_turn_deadline_s < 60 < s.ai_lock_ttl_s
