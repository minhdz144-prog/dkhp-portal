import pytest
from httpx import AsyncClient

from app.core.config import TEST_PASSWORD_PREFIX, settings


async def test_health_reports_db_and_replica_set(client: AsyncClient) -> None:
    res = await client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["ok"] is True
    assert body["data"]["replicaSet"] is True  # transaction cần replica set (Atlas có sẵn)
    assert body["data"]["db"]


async def test_health_works_without_internal_key(anon_client: AsyncClient) -> None:
    res = await anon_client.get("/health")
    assert res.status_code == 200


async def test_write_without_internal_key_is_rejected(anon_client: AsyncClient) -> None:
    # Trình duyệt gọi thẳng (qua /api/py rewrites) không có khóa nội bộ → mọi phương thức ghi bị chặn
    for method in ("POST", "PUT", "PATCH", "DELETE"):
        res = await anon_client.request(method, "/health")
        assert res.status_code == 403, method
        assert res.json() == {"ok": False, "error": res.json()["error"], "code": "FORBIDDEN"}


async def test_write_with_wrong_internal_key_is_rejected(anon_client: AsyncClient) -> None:
    res = await anon_client.post("/health", headers={"X-Internal-Key": "sai-khoa"})
    assert res.status_code == 403


async def test_correct_internal_key_passes_middleware(client: AsyncClient) -> None:
    # Có khóa → qua được lớp chặn, tới định tuyến (/health không có POST → 405, vẫn là envelope tiếng Việt)
    res = await client.post("/health")
    assert res.status_code == 405
    assert res.json() == {"ok": False, "error": "Phương thức không được hỗ trợ.", "code": "METHOD_NOT_ALLOWED"}


async def test_empty_internal_key_header_is_rejected(anon_client: AsyncClient) -> None:
    res = await anon_client.post("/health", headers={"X-Internal-Key": ""})
    assert res.status_code == 403


async def test_unknown_route_returns_envelope(client: AsyncClient) -> None:
    # Sai đường dẫn → mã RIÊNG (khác NOT_FOUND của service) để phía Next không nuốt thành null
    res = await client.get("/khong-co")
    assert res.status_code == 404
    assert res.json() == {"ok": False, "error": "Không tìm thấy dữ liệu.", "code": "ROUTE_NOT_FOUND"}


async def test_health_modes_hidden_without_internal_key(anon_client: AsyncClient) -> None:
    # /health mở công khai qua rewrites → không lộ chế độ AI / mail / mật khẩu ban đầu ra ngoài (red team #14)
    res = await anon_client.get("/health")
    assert set(res.json()["data"]) == {"db", "replicaSet"}


async def test_health_modes_with_internal_key(client: AsyncClient, monkeypatch: pytest.MonkeyPatch) -> None:
    # E2E / quay video dùng để dừng sớm nếu backend không phải đồ giả (pytest ép AI + mail giả, tiền tố rỗng)
    data = (await client.get("/health")).json()["data"]
    assert (data["ai"], data["mail"], data["initialPassword"]) == ("fake", "fake", "off")
    assert data["randomness"] == "fake"  # Gđ 12: số ngẫu nhiên công cộng giả (không gọi drand)
    for prefix, mode in ((TEST_PASSWORD_PREFIX, "test"), ("Khac@", "on")):
        monkeypatch.setattr(settings, "default_password_prefix", prefix)
        assert (await client.get("/health")).json()["data"]["initialPassword"] == mode
