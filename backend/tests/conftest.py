"""Fixture dùng chung cho pytest.

- `db_test`: database RIÊNG cho kiểm thử ghi (`dkhp_pytest`), xóa sạch cuối phiên — không đụng dữ liệu demo.
- `client`: gọi app qua ASGITransport (không mở cổng mạng), có sẵn khóa nội bộ như server Next.
- `anon_client`: giống trình duyệt gọi thẳng — KHÔNG có khóa nội bộ.
- `fixed_now`: ghi đè `get_now` bằng giờ cố định (giống golden master).

⚠ TẤM CHẮN TRỢ LÝ AI (Gđ 10) — phải chạy TRƯỚC mọi `from app…`: `settings = Settings()` đọc `.env.local` ngay lúc import
(có thể có khóa Gemini thật + `AI_PROVIDER=gemini`) → ép AI giả + khóa rỗng bằng biến môi trường (ưu tiên hơn tệp .env),
rồi vá transport của httpx (đồng bộ LẪN bất đồng bộ) để không request nào ra ngoài máy. `ASGITransport` (gọi app) và
`MockTransport` (giả Google) là lớp khác → không bị chặn. pymongo dùng socket riêng (cần Atlas) → không đụng.
"""

import os

os.environ["AI_PROVIDER"] = "fake"
os.environ["GEMINI_API_KEY"] = ""
# Gđ 11: mail giả + mọi biến mail / miền / tiền tố mật khẩu RỖNG (kể cả khi `.env.local` có SMTP thật, tiền tố thật)
os.environ["MAIL_PROVIDER"] = "fake"
for _name in (
    "DEFAULT_PASSWORD_PREFIX",
    "EDU_EMAIL_DOMAINS",
    "MAIL_SMTP_USER",
    "MAIL_SMTP_PASSWORD",
    "MAIL_FROM",
    "MAIL_ALLOWED_RECIPIENTS",
):
    os.environ[_name] = ""
# Gđ 12: số ngẫu nhiên công cộng GIẢ (không gọi drand, có ngay) + khóa bốc thăm THỬ cố định (`.env.local` có thể có
# khóa thật)
os.environ["PUBLIC_RANDOMNESS"] = "fake"
os.environ["LOTTERY_KEY"] = "pytest-lottery-key-" + "0" * 45
os.environ["PREFERENCE_SAVES_PER_HOUR"] = "30"
# Gđ 14: cổng thanh toán GIẢ + mã/bí mật THỬ (`.env.local` có thể có mã sandbox thật) — không test nào gọi VNPay
os.environ["PAYMENT_PROVIDER"] = "fake"
os.environ["VNPAY_TMN_CODE"] = "E2ETEST1"
os.environ["VNPAY_HASH_SECRET"] = "NTTSITE-E2E-ONLY-vnpay-test-secret-0000000000000000"
os.environ["PAYMENT_RETURN_URL"] = ""
os.environ["PAYMENT_CREATES_PER_HOUR"] = "10"
os.environ["PAYMENT_QUERIES_PER_HOUR"] = "30"

import smtplib
from typing import Any

import httpx


def _no_smtp(*_a: Any, **_k: Any) -> None:
    raise RuntimeError("pytest chặn kết nối SMTP ra ngoài")


# Gđ 11: không test nào mở được kết nối SMTP thật (test muốn giả lập thì thay `smtp.smtplib.SMTP_SSL`)
smtplib.SMTP.__init__ = _no_smtp  # type: ignore[method-assign]
smtplib.SMTP_SSL.__init__ = _no_smtp  # type: ignore[method-assign]

_ALLOWED_HOSTS = frozenset({"test", "testserver", "localhost", "127.0.0.1"})


def _guard(request: httpx.Request) -> None:
    if request.url.host not in _ALLOWED_HOSTS:
        raise RuntimeError(f"pytest chặn request ra mạng ngoài: {request.url.host}")


_sync_handle = httpx.HTTPTransport.handle_request
_async_handle = httpx.AsyncHTTPTransport.handle_async_request


def _shielded_sync(self: httpx.HTTPTransport, request: httpx.Request) -> httpx.Response:
    _guard(request)
    return _sync_handle(self, request)


async def _shielded_async(self: httpx.AsyncHTTPTransport, request: httpx.Request) -> httpx.Response:
    _guard(request)
    return await _async_handle(self, request)


httpx.HTTPTransport.handle_request = _shielded_sync  # type: ignore[method-assign]
httpx.AsyncHTTPTransport.handle_async_request = _shielded_async  # type: ignore[method-assign]

from collections.abc import AsyncIterator, Iterator
from datetime import UTC, datetime

import pytest
from httpx import ASGITransport, AsyncClient
from pymongo.asynchronous.database import AsyncDatabase

from app.api.deps import get_db, get_now
from app.core import db as core_db
from app.core.config import settings
from app.main import app
from app.repositories.indexes import ensure_indexes

FIXED_NOW = datetime(2026, 11, 11, 3, 0, 0, tzinfo=UTC)


@pytest.fixture(scope="session")
async def db_test() -> AsyncIterator[AsyncDatabase]:
    name = settings.mongodb_test_db
    # Chốt an toàn: không bao giờ chạy kiểm thử ghi trên DB dữ liệu demo
    assert name != core_db.main_db_name() and "test" in name, f"DB kiểm thử không hợp lệ: {name}"
    database = core_db.get_client()[name]
    # Dọn cả ĐẦU phiên: lần chạy trước bị ngắt giữa chừng (Ctrl+C, máy tắt) để lại dữ liệu → unique index / fixture
    # có giá trị cố định bị E11000 ở lần sau (review T6.05)
    for col in await database.list_collection_names():
        await database.drop_collection(col)
    await ensure_indexes(database)
    yield database
    # Tài khoản Atlas không có quyền dropDatabase → xóa từng collection
    for col in await database.list_collection_names():
        await database.drop_collection(col)
    await core_db.close_client()


@pytest.fixture(scope="session")
async def client(db_test: AsyncDatabase) -> AsyncIterator[AsyncClient]:
    app.dependency_overrides[get_db] = lambda: db_test
    transport = ASGITransport(app=app)
    async with AsyncClient(
        transport=transport, base_url="http://test", headers={"X-Internal-Key": settings.internal_api_key}
    ) as c:
        yield c
    app.dependency_overrides.pop(get_db, None)


@pytest.fixture(scope="session")
async def anon_client(client: AsyncClient) -> AsyncIterator[AsyncClient]:
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c:
        yield c


@pytest.fixture
def fixed_now() -> Iterator[datetime]:
    app.dependency_overrides[get_now] = lambda: FIXED_NOW
    yield FIXED_NOW
    app.dependency_overrides.pop(get_now, None)
