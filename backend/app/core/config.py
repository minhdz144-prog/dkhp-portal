"""Cấu hình đọc từ biến môi trường (dùng CHUNG tệp `.env.local` ở gốc repo với Next.js).

Trên máy dev: đọc `<repo>/.env.local` theo đường dẫn tuyệt đối (chạy từ thư mục nào cũng được).
Khi deploy: không có tệp → lấy từ biến môi trường của nền tảng.
"""

import hashlib
import logging
from pathlib import Path
from typing import Literal, Self
from urllib.parse import urlsplit

from pydantic import SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from app.payments.vnpay import (
    SANDBOX_API_URL,
    SANDBOX_HOSTS,
    SANDBOX_PAY_URL,
    TEST_TMN_CODE,
    TEST_VNPAY_SECRET,
    GatewayConfig,
)

REPO_ROOT = Path(__file__).resolve().parents[3]  # backend/app/core/config.py → <repo>

logger = logging.getLogger("lo_trinh")

type AiProvider = Literal["off", "fake", "gemini"]
type MailProvider = Literal["off", "fake", "smtp"]
type InitialPasswordMode = Literal["off", "test", "on"]
type RandomnessMode = Literal["off", "fake", "drand"]
type PaymentProvider = Literal["off", "fake", "vnpay"]

PAYMENT_RETURN_PATH = "/sinh-vien/hoc-phi/ket-qua"

# Tiền tố mật khẩu ban đầu của KIỂM THỬ (E2E, quay video) — trùng `scripts/lib/fake-env.mjs` (vitest đối chiếu)
TEST_PASSWORD_PREFIX = "E2e@"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=REPO_ROOT / ".env.local", env_file_encoding="utf-8", extra="ignore", case_sensitive=False
    )

    mongodb_uri: str
    # Tên DB chính; bỏ trống → lấy từ đường dẫn trong MONGODB_URI (…mongodb.net/dkhp?…)
    mongodb_db: str | None = None
    # DB riêng cho kiểm thử ghi (pytest) — bị xóa cuối mỗi phiên kiểm thử
    mongodb_test_db: str = "dkhp_pytest"
    # Bí mật CHỈ server Next biết: mọi yêu cầu ghi vào API phải kèm header X-Internal-Key
    internal_api_key: str = ""
    session_ttl_days: int = 7
    node_env: str = "development"
    # Vercel đặt sẵn: "production" | "preview" | "development" (máy dev: không có)
    vercel_env: str = ""

    # ---- Trợ lý AI (Giai đoạn 10). MỌI trần đọc được từ env → E2E/quay video đặt cao, không đụng hạn mức thật.
    # off = tắt hẳn · fake = AI giả kịch bản sẵn (kiểm thử, không ra mạng) · gemini = Google Gemini API
    ai_provider: AiProvider = "off"
    gemini_api_key: SecretStr = SecretStr("")  # repr/log chỉ in "**********"
    gemini_model: str = "gemini-3.5-flash-lite"
    gemini_fallback_model: str = "gemini-3.1-flash-lite"
    gemini_thinking_level: Literal["minimal", "low", "medium", "high"] = "low"
    ai_user_per_minute: int = 5  # số CÂU HỎI / SV / phút
    ai_user_per_day: int = 30  # số CÂU HỎI / SV / ngày (ngày giờ VN)
    # Số LƯỢT GỌI MODEL toàn hệ thống (đúng đơn vị Google tính) = ⌊0,8 × hạn mức thật⌋ — đo ở AI Studio 21/11/2026:
    # gemini-3.5-flash-lite gói miễn phí 15 RPM · 500 RPD
    ai_global_calls_per_day: int = 400
    ai_global_calls_per_minute: int = 12
    ai_retention_days: int = 180  # lưu hội thoại kể từ lần hỏi cuối
    ai_max_model_calls: int = 4  # lượt gọi model tối đa cho 1 câu hỏi (vòng công cụ)
    ai_turn_deadline_s: float = 45  # hạn tổng 1 câu < maxDuration 60 s của Next < khóa 90 s
    ai_lock_ttl_s: int = 90
    ai_history_turns: int = 6  # số lượt hỏi/đáp cũ gửi kèm (chỉ chữ)
    ai_max_input_chars: int = 2000
    ai_max_output_tokens: int = 800
    ai_consent_version: str = "2026-11-v1"

    # ---- Mật khẩu ban đầu + email trường cấp (Giai đoạn 11)
    # Tiền tố mật khẩu ban đầu của SV mới (tiền tố + ngày sinh ddMMyyyy). TRỐNG = mật khẩu ngẫu nhiên. ⚠ KHÔNG dùng mẫu
    # mật khẩu thật của trường.
    default_password_prefix: str = ""
    # Tên miền email trường cấp được phép, cách nhau bằng dấu phẩy. TRỐNG = không nhập được email trường cấp.
    edu_email_domains: str = ""
    # off = không gửi mail · fake = ghi vào DB (kiểm thử) · smtp = gửi thật (chỉ tới danh sách cho phép)
    mail_provider: MailProvider = "off"
    mail_smtp_host: str = "smtp.gmail.com"
    mail_smtp_port: int = 465  # TLS ngầm
    mail_smtp_user: str = ""
    mail_smtp_password: SecretStr = SecretStr("")  # Gmail: App Password, KHÔNG phải mật khẩu tài khoản
    mail_from: str = ""  # trống = mail_smtp_user
    # Địa chỉ ĐƯỢC PHÉP nhận mail, cách nhau bằng dấu phẩy (email trong DB là giả, mã SV có thể trùng người thật)
    mail_allowed_recipients: str = ""
    mail_per_day: int = 40  # trần số thư/ngày toàn hệ thống
    # ---- Quên mật khẩu (T11.04) — mọi trần đọc từ env để E2E nâng
    reset_ip_per_15min: int = 30
    reset_account_per_hour: int = 3
    reset_account_per_day: int = 5
    reset_confirm_per_minute: int = 20

    # ---- Đăng ký theo nguyện vọng (Giai đoạn 12)
    # Bí mật bốc thăm của MỖI đợt = HMAC(LOTTERY_KEY, mã đợt) — KHÔNG lưu DB (người chỉ đọc được DB không biết).
    # ⚠ KHÔNG đổi khi còn đợt chưa xong: mã cam kết đã công bố sẽ không khớp → phân bổ bị từ chối.
    lottery_key: SecretStr = SecretStr("")
    # Số ngẫu nhiên công cộng trộn vào khóa bốc thăm (RFC 3797): drand = League of Entropy · fake = giả, có ngay
    # (kiểm thử) · off = không dùng (đảm bảo yếu hơn — trang ghi rõ)
    public_randomness: RandomnessMode = "off"
    preference_saves_per_hour: int = 30  # số lần lưu nguyện vọng / SV / giờ

    # ---- Học phí — thanh toán VNPay SANDBOX (Gđ 14). off = tắt tạo lệnh (IPN / đồng bộ / hết hạn VẪN chạy để quay lui
    # không mất tiền) · fake = cổng giả lập trong app, ký bằng bí mật THỬ (E2E, quay video) · vnpay = sandbox thật
    payment_provider: PaymentProvider = "off"
    vnpay_tmn_code: str = ""
    vnpay_hash_secret: SecretStr = SecretStr("")  # CHỈ backend biết
    vnpay_pay_url: str = SANDBOX_PAY_URL
    vnpay_api_url: str = SANDBOX_API_URL
    payment_return_url: str = ""  # tuyệt đối, đường dẫn PHẢI là /sinh-vien/hoc-phi/ket-qua
    vnpay_server_ip: str = "127.0.0.1"  # `vnp_IpAddr` của querydr (IP máy chủ gọi API)
    payment_order_ttl_minutes: int = 15
    payment_creates_per_hour: int = 10  # số lệnh / SV / giờ
    payment_queries_per_hour: int = 30  # số lần hỏi lại VNPay / SV / giờ

    @model_validator(mode="after")
    def _check_payment(self) -> Self:
        """Chỉ host sandbox của VNPay; URL trả về đúng đường dẫn; đồ giả / bí mật thử không lọt lên Vercel (RT5)."""
        for url in (self.vnpay_pay_url, self.vnpay_api_url):
            parts = urlsplit(url)
            if parts.scheme != "https" or parts.hostname not in SANDBOX_HOSTS:
                hosts = " hoặc ".join(f"https://{h}/…" for h in sorted(SANDBOX_HOSTS))
                raise ValueError(f"URL VNPay phải là {hosts} (chỉ môi trường thử nghiệm).")
        if self.payment_return_url:
            parts = urlsplit(self.payment_return_url)
            if (
                parts.scheme not in ("http", "https")
                or parts.path != PAYMENT_RETURN_PATH
                or parts.query
                or parts.fragment
            ):
                raise ValueError(f"PAYMENT_RETURN_URL phải là địa chỉ tuyệt đối tới {PAYMENT_RETURN_PATH}.")
        if self.vercel_env:
            secret = self.vnpay_hash_secret.get_secret_value()
            if self.payment_provider == "fake":
                raise ValueError("PAYMENT_PROVIDER=fake không được dùng trên Vercel.")
            if secret == TEST_VNPAY_SECRET or self.vnpay_tmn_code == TEST_TMN_CODE:
                raise ValueError("Bí mật / mã website VNPay đang là giá trị KIỂM THỬ — không được dùng trên Vercel.")
            if secret and len(secret) < 32:
                raise ValueError("VNPAY_HASH_SECRET quá ngắn (< 32 ký tự).")
            if self.payment_return_url and not self.payment_return_url.startswith("https://"):
                raise ValueError("PAYMENT_RETURN_URL trên Vercel phải là https.")
        return self

    @model_validator(mode="after")
    def _check_ai(self) -> Self:
        if self.ai_provider == "fake" and self.vercel_env == "production":
            raise ValueError("AI_PROVIDER=fake không được dùng trên bản production.")
        return self

    @model_validator(mode="after")
    def _check_account_modes(self) -> Self:
        """Đồ giả của kiểm thử không được lọt lên Vercel (mã / mật khẩu đọc được từ DB hoặc từ mã nguồn công khai)."""
        if self.vercel_env and self.mail_provider == "fake":
            raise ValueError("MAIL_PROVIDER=fake không được dùng trên Vercel.")
        if self.vercel_env and self.public_randomness == "fake":
            raise ValueError("PUBLIC_RANDOMNESS=fake không được dùng trên Vercel (số ngẫu nhiên đoán trước được).")
        if self.vercel_env and self.default_password_prefix == TEST_PASSWORD_PREFIX:
            raise ValueError("DEFAULT_PASSWORD_PREFIX đang là tiền tố kiểm thử — không được dùng trên Vercel.")
        if self.default_password_prefix != self.default_password_prefix.strip():
            raise ValueError("DEFAULT_PASSWORD_PREFIX không được có khoảng trắng ở đầu/cuối.")
        return self

    @property
    def email_domains(self) -> frozenset[str]:
        return frozenset(d.strip().lower().lstrip("@") for d in self.edu_email_domains.split(",") if d.strip())

    @property
    def mail_allowlist(self) -> frozenset[str]:
        return frozenset(a.strip().lower() for a in self.mail_allowed_recipients.split(",") if a.strip())


def effective_ai_provider(s: "Settings") -> AiProvider:
    """Chế độ AI thật sự chạy: `gemini` mà thiếu khóa → `off` (không gọi Google với khóa rỗng)."""
    if s.ai_provider == "gemini" and not s.gemini_api_key.get_secret_value():
        return "off"
    return s.ai_provider


def effective_mail_provider(s: "Settings") -> MailProvider:
    """Chế độ mail thật sự chạy: `smtp` mà thiếu tài khoản / mật khẩu ứng dụng → `off`."""
    if s.mail_provider == "smtp" and not (s.mail_smtp_user and s.mail_smtp_password.get_secret_value()):
        return "off"
    return s.mail_provider


def lottery_key_id(s: "Settings") -> str:
    """Mã NHẬN DẠNG khóa bốc thăm (12 ký tự đầu của SHA-256 có nhãn) — không lộ khóa; "" = chưa cấu hình.
    `/health` báo (có khóa nội bộ) để E2E / testkit chắc chắn dùng CÙNG khóa với backend (khác khóa → mã cam kết
    lệch)."""
    key = s.lottery_key.get_secret_value()
    return hashlib.sha256(f"NTT-NV/1/key-id|{key}".encode()).hexdigest()[:12] if key else ""


def effective_payment_provider(s: "Settings") -> PaymentProvider:
    """Chế độ thanh toán thật sự chạy: `vnpay` mà thiếu mã website / bí mật / URL trả về → `off`."""
    if s.payment_provider == "vnpay" and not (
        s.vnpay_tmn_code and s.vnpay_hash_secret.get_secret_value() and s.payment_return_url
    ):
        return "off"
    return s.payment_provider


def payment_gateway_config(s: "Settings", for_confirm: bool = False) -> GatewayConfig | None:
    """Cổng đang dùng. `fake` LUÔN ký bằng bí mật THỬ (bỏ qua bí mật trong `.env.local`). `for_confirm`: khi đã tắt
    (`off`)
    nhưng vẫn còn mã VNPay → vẫn KIỂM được kết quả + hỏi lại VNPay (quay lui không làm mất tiền đã trả)."""
    mode = effective_payment_provider(s)
    secret = s.vnpay_hash_secret.get_secret_value()
    if mode == "off" and for_confirm and s.vnpay_tmn_code and secret:
        mode = "vnpay"
    if mode == "fake":
        return GatewayConfig(
            "fake", TEST_TMN_CODE, TEST_VNPAY_SECRET, s.vnpay_pay_url, s.vnpay_api_url, s.payment_return_url,
            s.vnpay_server_ip,
        )  # fmt: skip
    if mode == "vnpay":
        return GatewayConfig(
            "vnpay", s.vnpay_tmn_code, secret, s.vnpay_pay_url, s.vnpay_api_url, s.payment_return_url, s.vnpay_server_ip
        )
    return None


def payment_key_id(s: "Settings") -> str:
    """Mã NHẬN DẠNG bí mật VNPay đang dùng (12 ký tự của SHA-256 có nhãn) — không lộ bí mật; "" = chưa cấu hình. E2E
    kiểm
    backend đang ký bằng bí mật THỬ."""
    cfg = payment_gateway_config(s, for_confirm=True)
    return hashlib.sha256(f"NTT-PAY/1/key-id|{cfg.secret}".encode()).hexdigest()[:12] if cfg else ""


def initial_password_mode(s: "Settings") -> InitialPasswordMode:
    if not s.default_password_prefix:
        return "off"
    return "test" if s.default_password_prefix == TEST_PASSWORD_PREFIX else "on"


settings = Settings()  # type: ignore[call-arg]  # mongodb_uri lấy từ môi trường

if settings.ai_provider == "gemini" and effective_ai_provider(settings) == "off":
    logger.warning("AI_PROVIDER=gemini nhưng thiếu GEMINI_API_KEY → Trợ lý AI tắt.")
if settings.payment_provider == "vnpay" and effective_payment_provider(settings) == "off":
    logger.warning("PAYMENT_PROVIDER=vnpay nhưng thiếu VNPAY_TMN_CODE / VNPAY_HASH_SECRET / PAYMENT_RETURN_URL → tắt.")
if settings.mail_provider == "smtp" and effective_mail_provider(settings) == "off":
    logger.warning("MAIL_PROVIDER=smtp nhưng thiếu MAIL_SMTP_USER / MAIL_SMTP_PASSWORD → gửi mail tắt.")
