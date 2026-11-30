"""Đăng nhập kiểm thử bằng phiên THẬT (`auth_sessions` + cookie `lt_session` như server Next) — dùng chung.

Tách từ `tests/admin/conftest.py` (T10.02) để `tests/assistant` gọi route `/me/assistant/*` như sinh viên thật.
"""

import itertools
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from bson import ObjectId
from httpx import AsyncClient, Response
from pymongo.asynchronous.database import AsyncDatabase

from app.core.db import Doc
from app.schemas.auth import CurrentUser
from app.services.auth_service import _create_session  # pyright: ignore[reportPrivateUsage]

_seq = itertools.count(1)


@dataclass
class Api:
    """Một người dùng đã đăng nhập gọi API (cookie phiên thật)."""

    client: AsyncClient
    token: str
    actor: CurrentUser

    async def raw(self, method: str, path: str, json: Any = None) -> Response:
        return await self.client.request(method, path, json=json, headers={"Cookie": f"lt_session={self.token}"})

    async def call(self, method: str, path: str, json: Any = None) -> dict[str, Any]:
        """Envelope `{ok, data} | {ok:false, error, code}` (lỗi nghiệp vụ = HTTP 200)."""
        res = await self.raw(method, path, json)
        assert res.status_code in (200, 404, 422), f"{method} {path} → {res.status_code} {res.text[:300]}"
        return res.json()

    @property
    def oid(self) -> ObjectId:
        return ObjectId(self.actor["id"])


async def login_as(client: AsyncClient, db: AsyncDatabase[Doc], role: str, username: str | None = None) -> Api:
    n = next(_seq)
    username = username or f"zz{role[:3]}{n:04d}"
    now = datetime.now(UTC)
    user = {
        "name": f"Kiểm thử {role} {n}",
        "email": f"{username}@test.lotrinh.local",
        "emailVerified": True,
        "username": username,
        "displayUsername": username,
        "role": role,
        "createdAt": now,
        "updatedAt": now,
    }
    uid = (await db["user"].insert_one(user)).inserted_id
    token, _ = await _create_session(db, uid, now)
    return Api(client, token, {"id": str(uid), "name": user["name"], "username": username, "role": role})  # type: ignore[typeddict-item]
