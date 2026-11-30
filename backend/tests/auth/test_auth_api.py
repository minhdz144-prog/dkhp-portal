"""Đăng nhập / phiên / thu hồi / khóa tạm / rate limit qua HTTP (ASGITransport, DB `dkhp_pytest`).

Dịch từ `scripts/check-auth.ts` + phần phiên của `check-users.ts`. Mỗi test dùng IP riêng (`X-Client-IP`)
để bộ đếm rate limit không ảnh hưởng nhau.
"""

import asyncio
import itertools
import time
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from typing import Annotated, Any

import pytest
from bson import ObjectId
from fastapi import APIRouter, Depends
from httpx import AsyncClient
from pymongo.asynchronous.database import AsyncDatabase

from app.api.deps import get_db, require_role
from app.core.db import Doc, get_database
from app.core.result import ok
from app.main import app
from app.schemas.auth import CurrentUser
from app.services import auth_service

PASSWORD = "LoTrinh@2026"
_ip_counter = itertools.count(1)

# Router CHỈ dùng trong kiểm thử: kiểm tra `require_role` thật trên 1 endpoint
_probe = APIRouter()


@_probe.get("/__test__/admin-only")
async def _admin_only(user: Annotated[CurrentUser, Depends(require_role("admin"))]) -> dict[str, Any]:
    return ok(user)


app.include_router(_probe)


def fresh_ip() -> str:
    return f"10.20.0.{next(_ip_counter)}"


async def make_user(db: AsyncDatabase[Doc], username: str, role: str = "student", password: str = PASSWORD) -> str:
    """Tạo tài khoản giống cấu trúc Better Auth (user + account credential)."""
    await db["user"].delete_many({"username": username})
    uid = ObjectId()
    now = datetime.now(UTC)
    await db["user"].insert_one(
        {
            "_id": uid,
            "name": f"Kiểm thử {username}",
            "email": f"{username}@kiemthu.local",
            "username": username,
            "displayUsername": username,
            "role": role,
            "emailVerified": False,
            "createdAt": now,
            "updatedAt": now,
        }
    )
    await db["account"].delete_many({"userId": uid})
    await auth_service.create_credential(db, uid, password, now)
    await db["loginlocks"].delete_many({"username": username})
    return str(uid)


async def login(client: AsyncClient, username: str, password: str = PASSWORD, ip: str | None = None) -> Any:
    return await client.post(
        "/auth/login", json={"username": username, "password": password}, headers={"X-Client-IP": ip or fresh_ip()}
    )


def cookie(token: str) -> dict[str, str]:
    return {"Cookie": f"lt_session={token}"}


async def test_login_success_returns_token_and_user(client: AsyncClient, db_test: AsyncDatabase[Doc]) -> None:
    await make_user(db_test, "zzauth-sv1")
    res = await login(client, "ZZAUTH-SV1 ")  # không phân biệt hoa thường, bỏ khoảng trắng (như Better Auth)
    body = res.json()
    assert res.status_code == 200 and body["ok"] is True
    assert body["data"]["user"]["username"] == "zzauth-sv1" and body["data"]["user"]["role"] == "student"
    token = body["data"]["token"]
    me = await client.get("/auth/me", headers=cookie(token))
    assert me.json()["data"]["username"] == "zzauth-sv1"
    # DB chỉ lưu bản băm của token
    assert await db_test["auth_sessions"].count_documents({"tokenHash": token}) == 0


async def test_wrong_password_and_unknown_user_same_message(client: AsyncClient, db_test: AsyncDatabase[Doc]) -> None:
    await make_user(db_test, "zzauth-sv2")
    wrong = await login(client, "zzauth-sv2", "sai-mat-khau")
    unknown = await login(client, "zzauth-khong-co", "sai-mat-khau")
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json()["code"] == unknown.json()["code"] == "INVALID_CREDENTIALS"
    assert wrong.json()["error"] == unknown.json()["error"]  # không lộ "tài khoản có tồn tại hay không"


async def test_me_without_or_with_forged_cookie_is_401(client: AsyncClient) -> None:
    assert (await client.get("/auth/me")).status_code == 401
    res = await client.get("/auth/me", headers=cookie("gia-mao"))
    assert res.status_code == 401 and res.json()["code"] == "UNAUTHENTICATED"


async def test_logout_invalidates_session(client: AsyncClient, db_test: AsyncDatabase[Doc]) -> None:
    await make_user(db_test, "zzauth-sv3")
    token = (await login(client, "zzauth-sv3")).json()["data"]["token"]
    assert (await client.post("/auth/logout", headers=cookie(token))).json()["ok"] is True
    assert (await client.get("/auth/me", headers=cookie(token))).status_code == 401


async def test_revoke_sessions_is_immediate(client: AsyncClient, db_test: AsyncDatabase[Doc]) -> None:
    """PĐT đặt lại mật khẩu → phiên cũ mất hiệu lực NGAY (lỗi cookie cache 5 phút đã sửa ở Phiên 6)."""
    uid = await make_user(db_test, "zzauth-sv4")
    token = (await login(client, "zzauth-sv4")).json()["data"]["token"]
    assert await auth_service.set_password(db_test, uid, "MatKhauMoi123", datetime.now(UTC)) is True
    assert (await client.get("/auth/me", headers=cookie(token))).status_code == 401
    assert (await login(client, "zzauth-sv4")).status_code == 401  # mật khẩu cũ hết dùng được
    assert (await login(client, "zzauth-sv4", "MatKhauMoi123")).status_code == 200


async def test_deleted_user_session_is_invalid(client: AsyncClient, db_test: AsyncDatabase[Doc]) -> None:
    """Seed lại xóa `user` nhưng phiên còn → phiên mồ côi phải bị từ chối."""
    await make_user(db_test, "zzauth-sv5")
    token = (await login(client, "zzauth-sv5")).json()["data"]["token"]
    await db_test["user"].delete_many({"username": "zzauth-sv5"})
    assert (await client.get("/auth/me", headers=cookie(token))).status_code == 401


async def test_role_guard(client: AsyncClient, db_test: AsyncDatabase[Doc]) -> None:
    await make_user(db_test, "zzauth-sv6")
    await make_user(db_test, "zzauth-pdt", role="admin")
    sv = (await login(client, "zzauth-sv6")).json()["data"]["token"]
    pdt = (await login(client, "zzauth-pdt")).json()["data"]["token"]
    assert (await client.get("/__test__/admin-only")).status_code == 401
    forbidden = await client.get("/__test__/admin-only", headers=cookie(sv))
    assert forbidden.status_code == 403 and forbidden.json()["code"] == "FORBIDDEN"
    assert (await client.get("/__test__/admin-only", headers=cookie(pdt))).json()["data"]["role"] == "admin"


async def test_account_lock_after_five_failures(client: AsyncClient, db_test: AsyncDatabase[Doc]) -> None:
    await make_user(db_test, "zzauth-lock")
    for _ in range(5):
        assert (await login(client, "zzauth-lock", "sai")).status_code == 401
    locked = await login(client, "zzauth-lock")  # ĐÚNG mật khẩu nhưng đang khóa
    assert locked.status_code == 429 and locked.json()["code"] == "ACCOUNT_LOCKED"
    assert "15 phút" in locked.json()["error"]


async def test_success_resets_failure_count(client: AsyncClient, db_test: AsyncDatabase[Doc]) -> None:
    await make_user(db_test, "zzauth-reset")
    for _ in range(4):
        await login(client, "zzauth-reset", "sai")
    assert (await login(client, "zzauth-reset")).status_code == 200
    assert await db_test["loginlocks"].count_documents({"username": "zzauth-reset"}) == 0


async def test_rate_limit_per_ip(client: AsyncClient, db_test: AsyncDatabase[Doc]) -> None:
    ip = fresh_ip()
    statuses = [(await login(client, f"zzauth-rl{i}", "sai", ip=ip)).status_code for i in range(11)]
    assert statuses[:10] == [401] * 10
    assert statuses[10] == 429
    other = await login(client, "zzauth-rl-x", "sai", ip=fresh_ip())  # IP khác không bị ảnh hưởng
    assert other.status_code == 401


async def test_client_ip_header_ignored_without_internal_key(anon_client: AsyncClient) -> None:
    # Không có khóa nội bộ → bị chặn ngay ở middleware (không ai tự khai X-Client-IP để né rate limit được)
    res = await anon_client.post(
        "/auth/login", json={"username": "a", "password": "b"}, headers={"X-Client-IP": "1.1.1.1"}
    )
    assert res.status_code == 403


async def test_change_password_rotates_session(client: AsyncClient, db_test: AsyncDatabase[Doc]) -> None:
    """Đổi MK → mọi phiên cũ (kể cả phiên đang dùng) bị thu hồi, thiết bị hiện tại nhận token MỚI (như Better Auth)."""
    await make_user(db_test, "zzauth-cp")
    t1 = (await login(client, "zzauth-cp")).json()["data"]["token"]
    t2 = (await login(client, "zzauth-cp")).json()["data"]["token"]
    wrong = await client.post(
        "/auth/change-password", json={"currentPassword": "sai", "newPassword": "MatKhauMoi9"}, headers=cookie(t1)
    )
    assert wrong.json()["code"] == "INVALID_PASSWORD"
    weak = await client.post(
        "/auth/change-password", json={"currentPassword": PASSWORD, "newPassword": "chichucai"}, headers=cookie(t1)
    )
    assert weak.status_code == 422 and weak.json()["code"] == "VALIDATION"
    res = await client.post(
        "/auth/change-password", json={"currentPassword": PASSWORD, "newPassword": "MatKhauMoi9"}, headers=cookie(t1)
    )
    data = res.json()["data"]
    assert data["changed"] is True and data["token"] not in (t1, t2)
    assert (await client.get("/auth/me", headers=cookie(t1))).status_code == 401  # cookie cũ (có thể đã lộ) hết dùng
    assert (await client.get("/auth/me", headers=cookie(t2))).status_code == 401  # thiết bị khác bị đăng xuất
    assert (await client.get("/auth/me", headers=cookie(data["token"]))).status_code == 200  # phiên mới
    assert (await login(client, "zzauth-cp", "MatKhauMoi9")).status_code == 200


async def test_change_password_wrong_guesses_lock_account(client: AsyncClient, db_test: AsyncDatabase[Doc]) -> None:
    """Người cầm phiên KHÔNG đoán mật khẩu hiện tại vô hạn được: sai 5 lần → khóa tạm (cả đổi MK lẫn đăng nhập)."""
    await make_user(db_test, "zzauth-cpg")
    token = (await login(client, "zzauth-cpg")).json()["data"]["token"]
    body = {"currentPassword": "doan-sai-1", "newPassword": "MatKhauMoi9"}
    for _ in range(5):
        assert (await client.post("/auth/change-password", json=body, headers=cookie(token))).json()["code"] == (
            "INVALID_PASSWORD"
        )
    right = {"currentPassword": PASSWORD, "newPassword": "MatKhauMoi9"}
    res = await client.post("/auth/change-password", json=right, headers=cookie(token))
    assert res.json()["code"] == "ACCOUNT_LOCKED"
    assert (await login(client, "zzauth-cpg")).json()["code"] == "ACCOUNT_LOCKED"


async def test_parallel_wrong_guesses_counted_atomically(client: AsyncClient, db_test: AsyncDatabase[Doc]) -> None:
    """5 lần đoán sai SONG SONG (từ 5 IP) → đếm đủ 5 → khóa. Bản đọc-rồi-ghi cũ chỉ đếm được 1 (mất cập nhật)."""
    await make_user(db_test, "zzauth-race")
    results = await asyncio.gather(*(login(client, "zzauth-race", "sai", ip=fresh_ip()) for _ in range(5)))
    assert all(r.status_code == 401 for r in results)
    lock = await db_test["loginlocks"].find_one({"username": "zzauth-race"})
    assert lock is not None and lock["failedCount"] == 5 and lock["lockedUntil"] is not None
    assert (await login(client, "zzauth-race")).json()["code"] == "ACCOUNT_LOCKED"


async def test_set_password_clears_lock(client: AsyncClient, db_test: AsyncDatabase[Doc]) -> None:
    """PĐT đặt lại MK cho tài khoản đang bị khóa tạm → gỡ khóa, mật khẩu mới đăng nhập được ngay."""
    uid = await make_user(db_test, "zzauth-unlock")
    for _ in range(5):
        await login(client, "zzauth-unlock", "sai")
    assert (await login(client, "zzauth-unlock")).json()["code"] == "ACCOUNT_LOCKED"
    assert await auth_service.set_password(db_test, uid, "MatKhauTam123", datetime.now(UTC)) is True
    assert (await login(client, "zzauth-unlock", "MatKhauTam123")).status_code == 200


async def test_concurrent_logins_do_not_block_event_loop(client: AsyncClient, db_test: AsyncDatabase[Doc]) -> None:
    """scrypt chạy trong thread (R6): trong lúc 10 người đăng nhập cùng lúc, event loop VẪN phục vụ được việc khác.

    scrypt ~360 ms/lần trên máy dev → nếu chạy thẳng trên event loop, mỗi lần chặn mọi request khác ≥ 360 ms.
    Đo khoảng hở lớn nhất giữa các nhịp `sleep(0.02)` của 1 tác vụ chạy song song (không phụ thuộc tốc độ máy
    như đo tổng thời gian). Mutation đã thử: gọi `verify_password_sync` trực tiếp → khoảng hở > 0,3 s → đỏ.
    """
    await make_user(db_test, "zzauth-many")
    gaps: list[float] = []
    done = asyncio.Event()

    async def ticker() -> None:
        last = time.perf_counter()
        while not done.is_set():
            await asyncio.sleep(0.02)
            now = time.perf_counter()
            gaps.append(now - last)
            last = now

    tick = asyncio.create_task(ticker())
    results = await asyncio.gather(*(login(client, "zzauth-many") for _ in range(10)))
    done.set()
    await tick
    assert all(r.status_code == 200 for r in results)
    assert max(gaps) < 0.2, f"event loop bị chặn {max(gaps):.3f} s"


# ---------------------------------------------------------------- dữ liệu THẬT (cần `npm run seed`)


@pytest.fixture
async def main_db_client(client: AsyncClient, db_test: AsyncDatabase[Doc]) -> AsyncIterator[AsyncClient]:
    app.dependency_overrides[get_db] = get_database
    yield client
    app.dependency_overrides[get_db] = lambda: db_test


@pytest.mark.seeded
async def test_seeded_demo_student_logs_in_with_better_auth_hash(main_db_client: AsyncClient) -> None:
    """Tài khoản do seed (Better Auth) tạo đăng nhập được bằng backend Python — KHÔNG seed lại, không migrate."""
    ip = fresh_ip()
    res = await login(main_db_client, "2451010001", ip=ip)
    assert res.status_code == 200, res.json()
    body = res.json()["data"]
    assert body["user"]["role"] == "student"
    db = get_database()
    await auth_service.logout(db, body["token"])
    await db["login_attempts"].delete_many({"ip": ip})
