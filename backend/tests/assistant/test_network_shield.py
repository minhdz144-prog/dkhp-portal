"""Tấm chắn mạng của pytest (red team #6): KHÔNG request nào ra ngoài được, kể cả khi `.env.local` có khóa thật."""

import httpx
import pytest

from app.core.config import effective_ai_provider, settings


def test_sync_client_cannot_reach_internet() -> None:
    with httpx.Client() as c, pytest.raises(RuntimeError, match="chặn request ra mạng ngoài"):
        c.get("https://example.invalid/")


async def test_async_client_cannot_reach_internet() -> None:
    async with httpx.AsyncClient() as c:
        with pytest.raises(RuntimeError, match="chặn request ra mạng ngoài"):
            await c.get("https://example.invalid/v1beta/interactions")


async def test_mock_transport_still_allowed() -> None:
    transport = httpx.MockTransport(lambda _r: httpx.Response(200, text="ok"))
    async with httpx.AsyncClient(transport=transport) as c:
        assert (await c.get("https://generativelanguage.googleapis.com/x")).text == "ok"


def test_settings_forced_to_fake_without_key() -> None:
    # Ép bằng biến môi trường ở đầu tests/conftest.py TRƯỚC khi import app
    assert settings.ai_provider == "fake"
    assert settings.gemini_api_key.get_secret_value() == ""
    assert effective_ai_provider(settings) == "fake"
