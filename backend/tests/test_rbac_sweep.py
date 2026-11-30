"""RÀ PHÂN QUYỀN TOÀN BỘ ROUTE (review T6.04): mọi endpoint dưới /admin, /lecturer, /me phải
1. có kiểm tra đăng nhập trong cây dependency (không route nào "quên" `require_role`/`current_user`),
2. đúng vai trò theo tiền tố (/admin → admin, /lecturer → lecturer, /me → student trừ hồ sơ + thông báo),
3. và THẬT SỰ trả 401 khi chưa đăng nhập, 403 khi sai vai trò (gọi HTTP, không chỉ đọc code),
4. từ chối người còn cờ "phải đổi mật khẩu" (T11.03) — kể cả route dùng chung mọi vai trò; chỉ `/auth/*` mở.

Route mới thêm sau này (vd. phần ghi của T6.05) tự động nằm trong bài rà này.
"""

import re
from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.dependencies.models import Dependant
from fastapi.routing import APIRoute
from httpx import AsyncClient

from app.api.deps import active_user, current_user
from app.main import app

PROTECTED_PREFIXES = {"/admin": ("admin",), "/lecturer": ("lecturer",), "/me": ("student",)}
# /me dùng chung cho mọi vai trò (hồ sơ, thông báo) — chỉ cần đăng nhập
ANY_ROLE = {"/me/profile", "/me/notifications", "/me/notifications/read"}
ROLES = ("admin", "lecturer", "student")
FAKE_ID = "6af4bfe43c6d91b64864ffe8"


def _walk(dep: Dependant) -> Iterator[Any]:
    for sub in dep.dependencies:
        if sub.call is not None:
            yield sub.call
        yield from _walk(sub)


def required_roles(route: APIRoute) -> tuple[str, ...] | None:
    """Vai trò mà route đòi (đọc closure của `require_role`); chỉ `active_user` → (); không có gì → None.

    `current_user` trần KHÔNG tính: route dưới /me dùng nó sẽ mở cho người còn cờ đổi mật khẩu."""
    found: tuple[str, ...] | None = None
    for call in _walk(route.dependant):
        if getattr(call, "__qualname__", "").startswith("require_role.") and call.__closure__:
            cells = dict(zip(call.__code__.co_freevars, (c.cell_contents for c in call.__closure__), strict=True))
            return tuple(cells["roles"])
        if call is active_user:
            found = ()
    return found


def _flatten(routes: Any, prefix: str = "") -> Iterator[tuple[str, APIRoute]]:
    """FastAPI ≥ 0.16x bọc router con thành `_IncludedRouter` (không phải APIRoute) → duyệt vào `original_router`."""
    for route in routes:
        if isinstance(route, APIRoute):
            yield prefix + route.path, route
        elif hasattr(route, "original_router"):
            yield from _flatten(route.original_router.routes, prefix + route.include_context.prefix)


def protected_routes() -> list[tuple[str, str, APIRoute]]:
    out: list[tuple[str, str, APIRoute]] = []
    for path, route in _flatten(app.routes):
        if any(path.startswith(p + "/") for p in PROTECTED_PREFIXES):
            for method in sorted((route.methods or set()) - {"HEAD", "OPTIONS"}):
                out.append((method, path, route))
    return out


ROUTES = protected_routes()
IDS = [f"{m} {p}" for m, p, _ in ROUTES]


def test_sweep_covers_many_routes() -> None:
    # Chốt: bộ rà thật sự tìm thấy route (tránh "đạt" vì danh sách rỗng)
    assert len(ROUTES) >= 30


@pytest.mark.parametrize(("method", "path", "route"), ROUTES, ids=IDS)
def test_route_declares_expected_role(method: str, path: str, route: APIRoute) -> None:
    roles = required_roles(route)
    assert roles is not None, f"{method} {path} KHÔNG kiểm tra đăng nhập"
    prefix = next(p for p in PROTECTED_PREFIXES if path.startswith(p + "/"))
    expected = () if path in ANY_ROLE else PROTECTED_PREFIXES[prefix]
    assert roles == expected, f"{method} {path}: vai trò {roles} ≠ kỳ vọng {expected}"


def _url(path: str) -> str:
    return re.sub(r"\{[^}]+\}", FAKE_ID, path)


@pytest.mark.parametrize(("method", "path", "route"), ROUTES, ids=IDS)
async def test_anonymous_gets_401(client: AsyncClient, method: str, path: str, route: APIRoute) -> None:
    # `client` CÓ khóa nội bộ (như server Next) nhưng KHÔNG có cookie phiên → phải 401 trước khi đụng dữ liệu
    res = await client.request(method, _url(path), json={} if method != "GET" else None)
    assert res.status_code == 401, f"{method} {path} → {res.status_code} {res.text[:200]}"
    assert res.json()["code"] == "UNAUTHENTICATED"


@pytest.mark.parametrize(("method", "path", "route"), ROUTES, ids=IDS)
async def test_wrong_role_gets_403(client: AsyncClient, method: str, path: str, route: APIRoute) -> None:
    roles = required_roles(route) or ()
    if not roles:
        pytest.skip("route cho mọi vai trò đã đăng nhập")
    for role in (r for r in ROLES if r not in roles):
        user = {"id": FAKE_ID, "name": "ZZ RBAC", "username": "zzrbac", "role": role}
        app.dependency_overrides[current_user] = lambda u=user: u
        try:
            res = await client.request(method, _url(path), json={} if method != "GET" else None)
        finally:
            app.dependency_overrides.pop(current_user, None)
        assert res.status_code == 403, f"{method} {path} với vai trò {role} → {res.status_code}"
        assert res.json()["code"] == "FORBIDDEN"


@pytest.mark.parametrize(("method", "path", "route"), ROUTES, ids=IDS)
async def test_flagged_user_gets_password_change_required(
    client: AsyncClient, method: str, path: str, route: APIRoute
) -> None:
    """ĐÚNG vai trò nhưng còn cờ → 403 `PASSWORD_CHANGE_REQUIRED`; SAI vai trò + cờ → vẫn là lỗi vai trò (thứ tự)."""
    roles = required_roles(route) or ()
    for role in ROLES:
        user = {"id": FAKE_ID, "name": "ZZ RBAC", "username": "zzrbac", "role": role, "mustChangePassword": True}
        app.dependency_overrides[current_user] = lambda u=user: u
        try:
            res = await client.request(method, _url(path), json={} if method != "GET" else None)
        finally:
            app.dependency_overrides.pop(current_user, None)
        expected = "PASSWORD_CHANGE_REQUIRED" if not roles or role in roles else "FORBIDDEN"
        assert (res.status_code, res.json()["code"]) == (403, expected), f"{method} {path} / {role}"
