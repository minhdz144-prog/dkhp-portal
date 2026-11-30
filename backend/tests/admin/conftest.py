"""Fixture cho kiểm thử GHI của quản trị/giảng viên (T6.05).

Port từ `scripts/check-{admin,courses,news,users,grades}.ts`.

Gọi QUA HTTP (router + Pydantic + RBAC + service) bằng phiên THẬT: tạo tài khoản + `auth_sessions` trong DB kiểm thử
`dkhp_pytest`, gửi cookie `lt_session` như server Next. Dữ liệu thử có tiền tố ZZA/ZZB/ZZC/ZZD.
"""

from collections.abc import AsyncIterator
from typing import Any

import pytest
from bson import ObjectId
from httpx import AsyncClient
from pymongo.asynchronous.database import AsyncDatabase

from app.core.db import Doc
from tests.support.auth import Api, login_as


@pytest.fixture(scope="session")
async def admin(client: AsyncClient, db_test: AsyncDatabase[Doc]) -> AsyncIterator[Api]:
    yield await login_as(client, db_test, "admin")


@pytest.fixture(scope="session")
async def faculty(db_test: AsyncDatabase[Doc]) -> ObjectId:
    return (await db_test["faculties"].insert_one({"name": "Khoa ZZA", "type": "khoa", "website": None})).inserted_id


@pytest.fixture(scope="session")
async def major(db_test: AsyncDatabase[Doc], faculty: ObjectId) -> ObjectId:
    doc = {"code": "ZZA7480103", "name": "Ngành ZZA", "nameEn": "ZZA major", "facultyId": faculty}
    return (await db_test["majors"].insert_one(doc)).inserted_id


async def audit_count(db: AsyncDatabase[Doc], **flt: Any) -> int:
    return await db["auditlogs"].count_documents(flt)
