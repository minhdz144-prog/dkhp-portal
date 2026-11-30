"""MỌI ĐƯỜNG GHI MẬT KHẨU đi qua 1 hàm (T11.03 — RT5, RT6): cờ, hạn, phiên, khóa tạm, phiên bản mật khẩu luôn đúng;
đổi mật khẩu bằng compare-and-set; phiên sinh từ mật khẩu cũ không dùng được.
"""

import asyncio
import itertools
import re
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from bson import ObjectId
from httpx import AsyncClient
from pymongo.asynchronous.database import AsyncDatabase

from app.core.db import Doc
from app.schemas.auth import CurrentUser
from app.scripts import testkit
from app.services import auth_service, password_service, user_admin_service
from app.services.auth_service import login, me
from tests.support.auth import login_as

NOW = datetime(2030, 5, 6, 3, 0, tzinfo=UTC)
OLD = "MatKhauCu@1"
NEW = "MatKhauMoi@2"
_n = itertools.count(1)


async def account(db: AsyncDatabase[Doc], *, flagged: bool) -> tuple[str, ObjectId, ObjectId]:
    """Tài khoản SV đủ hồ sơ + phiên đang mở + khóa tạm đang đếm."""
    name, uid, sid = f"zzw{next(_n):05d}", ObjectId(), ObjectId()
    await db["user"].insert_one(
        {
            "_id": uid,
            "name": name,
            "email": f"{name}@test.lotrinh.local",
            "username": name,
            "role": "student",
            "mustChangePassword": flagged,
            "initialPasswordExpiresAt": NOW + timedelta(days=3) if flagged else None,
            "initialPasswordFailures": 7 if flagged else 0,
            "passwordVersion": 4,
        }
    )
    await auth_service.create_credential(db, uid, OLD, NOW)
    await db["students"].insert_one(
        {"_id": sid, "userId": uid, "studentCode": name, "fullName": name, "cohort": 2024, "majorId": ObjectId()}
    )
    await db["auth_sessions"].insert_one(
        {
            "tokenHash": f"zz-{uid}",
            "userId": uid,
            "createdAt": NOW,
            "expiresAt": NOW + timedelta(days=1),
            "passwordVersion": 4,
        }
    )
    await db["loginlocks"].insert_one({"username": name, "failedCount": 3, "lastFailedAt": NOW})
    return name, uid, sid


def actor(uid: ObjectId, name: str) -> CurrentUser:
    return {"id": str(uid), "name": name, "username": name, "role": "student"}


ADMIN: CurrentUser = {"id": str(ObjectId()), "name": "PĐT", "username": "zzpdt", "role": "admin"}

type Writer = Callable[[AsyncDatabase[Doc], str, ObjectId, ObjectId, Path], Awaitable[Any]]


async def w_change(db: AsyncDatabase[Doc], name: str, uid: ObjectId, _sid: ObjectId, _tmp: Path) -> Any:
    await db["loginlocks"].delete_many({"username": name})
    res = await auth_service.change_password(db, actor(uid, name), OLD, NEW, NOW)
    assert res["ok"], res
    return res


async def w_set(db: AsyncDatabase[Doc], name: str, uid: ObjectId, _sid: ObjectId, _tmp: Path) -> Any:
    assert await auth_service.set_password(db, str(uid), NEW, NOW)


async def w_admin_reset(db: AsyncDatabase[Doc], name: str, uid: ObjectId, sid: ObjectId, _tmp: Path) -> Any:
    res = await user_admin_service.reset_password(db, "student", str(sid), ADMIN, NOW)
    assert res["ok"], res


async def w_testkit_one(db: AsyncDatabase[Doc], name: str, uid: ObjectId, _sid: ObjectId, _tmp: Path) -> Any:
    assert (await testkit.set_password(db, name, NEW))["username"] == name


async def w_testkit_all(db: AsyncDatabase[Doc], name: str, uid: ObjectId, _sid: ObjectId, tmp: Path) -> Any:
    out = await testkit.set_passwords(db, {name: NEW}, tmp / "mat-khau.txt")
    assert name in out["kept"]


# đường ghi → (hàm, sau khi ghi có còn cờ "phải đổi" không)
WRITERS: dict[str, tuple[Writer, bool]] = {
    "change_password": (w_change, False),
    "set_password": (w_set, False),
    "PĐT đặt lại": (w_admin_reset, True),
    "testkit set-password": (w_testkit_one, False),
    "testkit set-passwords": (w_testkit_all, False),
}


@pytest.fixture
async def pw_db(db_test: AsyncDatabase[Doc]) -> Any:
    """DB RIÊNG: `set-passwords` đổi MỌI tài khoản và thu hồi MỌI phiên — không được đụng phiên của test khác."""
    from app.repositories.indexes import ensure_indexes

    db = db_test.client[f"{db_test.name}_writers"]
    for col in await db.list_collection_names():
        await db.drop_collection(col)
    await ensure_indexes(db)
    yield db
    for col in await db.list_collection_names():
        await db.drop_collection(col)


@pytest.mark.parametrize("flagged", [True, False], ids=["đang cờ", "bình thường"])
@pytest.mark.parametrize("writer", list(WRITERS))
async def test_every_writer_resets_account_state(
    pw_db: AsyncDatabase[Doc], tmp_path: Path, writer: str, flagged: bool
) -> None:
    write, still_flagged = WRITERS[writer]
    name, uid, sid = await account(pw_db, flagged=flagged)
    old_session = {"tokenHash": f"zz-{uid}"}
    await write(pw_db, name, uid, sid, tmp_path)
    user = await pw_db["user"].find_one({"_id": uid})
    assert user is not None
    assert user["mustChangePassword"] is still_flagged
    assert (user["initialPasswordExpiresAt"] is not None) is still_flagged, "hạn mật khẩu ban đầu phải theo cờ"
    assert user["initialPasswordFailures"] == 0
    assert user["passwordVersion"] == 5, "mỗi lần ghi mật khẩu tăng phiên bản đúng 1"
    assert await pw_db["auth_sessions"].count_documents(old_session) == 0, "mọi phiên cũ bị thu hồi"
    assert await pw_db["loginlocks"].count_documents({"username": name}) == 0, "khóa tạm được gỡ"
    assert (await login(pw_db, name, OLD, f"ip-{ObjectId()}", NOW))["ok"] is False, "mật khẩu cũ hết dùng được"
    if writer != "PĐT đặt lại":
        assert (await login(pw_db, name, NEW, f"ip-{ObjectId()}", NOW + timedelta(minutes=16)))["ok"]


async def test_set_password_command_refuses_unknown_user(pw_db: AsyncDatabase[Doc]) -> None:
    with pytest.raises(SystemExit, match="khong-co-ai"):
        await testkit.set_password(pw_db, "khong-co-ai", NEW)


def test_no_stray_password_writes_in_source() -> None:
    """Quét nguồn: chỉ `password_service.py` được SỬA `account.password` (tạo mới = `credential_doc`)."""
    root = Path(__file__).resolve().parents[2] / "app"
    update = re.compile(r"\[\"account\"\]\s*\.\s*(update_one|update_many|find_one_and_update|replace_one|bulk_write)")
    found = {p.relative_to(root).as_posix() for p in root.rglob("*.py") if update.search(p.read_text(encoding="utf-8"))}
    assert found == {"services/password_service.py"}
    inserts = {
        p.relative_to(root).as_posix()
        for p in root.rglob("*.py")
        if re.search(r"\[\"account\"\]\s*\.\s*insert", p.read_text(encoding="utf-8"))
    }
    allowed = {"services/auth_service.py", "services/user_admin_service.py", "scripts/testkit.py"}
    assert inserts <= allowed | {"scripts/load_test.py", "seed/__main__.py"}, inserts - allowed


# ---------------------------------------------------------------- RT6: compare-and-set + phiên bản mật khẩu


async def test_change_password_loses_to_a_reset_that_commits_in_between(
    db_test: AsyncDatabase[Doc], monkeypatch: pytest.MonkeyPatch
) -> None:
    """Đổi mật khẩu đã KIỂM mật khẩu cũ rồi mới bị PĐT đặt lại → không được ghi đè mật khẩu PĐT vừa cấp."""
    name, uid, sid = await account(db_test, flagged=False)
    await db_test["loginlocks"].delete_many({"username": name})
    real_hash = auth_service.hash_password
    reset: dict[str, Any] = {}

    async def slow_hash(password: str) -> str:
        if password == NEW:  # giữa "kiểm" và "ghi" của change_password
            reset.update(await user_admin_service.reset_password(db_test, "student", str(sid), ADMIN, NOW))
        return await real_hash(password)

    monkeypatch.setattr(auth_service, "hash_password", slow_hash)
    out = await auth_service.change_password(db_test, actor(uid, name), OLD, NEW, NOW)
    assert out["ok"] is False and out["code"] == "PASSWORD_CHANGED"
    assert (await login(db_test, name, NEW, f"ip-{ObjectId()}", NOW))["ok"] is False
    assert (await login(db_test, name, reset["data"]["tempPassword"], f"ip-{ObjectId()}", NOW))["ok"]


async def test_session_born_from_the_old_password_is_rejected(
    db_test: AsyncDatabase[Doc], monkeypatch: pytest.MonkeyPatch
) -> None:
    """Đăng nhập đã so đúng mật khẩu CŨ, mật khẩu đổi xong rồi phiên mới được ghi → phiên đó không dùng được."""
    name, uid, _ = await account(db_test, flagged=False)
    await db_test["loginlocks"].delete_many({"username": name})
    real_create = auth_service._create_session  # pyright: ignore[reportPrivateUsage]

    async def late_session(*args: Any, **kw: Any) -> Any:
        monkeypatch.setattr(auth_service, "_create_session", real_create)
        assert await auth_service.set_password(db_test, str(uid), NEW, NOW)  # đổi xong TRƯỚC khi phiên được ghi
        return await real_create(*args, **kw)

    monkeypatch.setattr(auth_service, "_create_session", late_session)
    out = await login(db_test, name, OLD, f"ip-{ObjectId()}", NOW)
    assert out["ok"], "đăng nhập chạy dở vẫn trả token…"
    assert await me(db_test, out["data"]["token"], NOW) is None, "…nhưng token đó vô dụng"


async def test_two_concurrent_changes_only_one_wins(db_test: AsyncDatabase[Doc]) -> None:
    name, uid, _ = await account(db_test, flagged=False)
    await db_test["loginlocks"].delete_many({"username": name})
    res = await asyncio.gather(
        *(auth_service.change_password(db_test, actor(uid, name), OLD, f"MatKhau@{i}x9", NOW) for i in range(2))
    )
    assert sorted(r["ok"] for r in res) == [False, True], res
    user = await db_test["user"].find_one({"_id": uid})
    assert user is not None and user["passwordVersion"] == 5


async def test_apply_new_password_is_atomic(db_test: AsyncDatabase[Doc], monkeypatch: pytest.MonkeyPatch) -> None:
    """Lỗi giữa chừng (sau khi ghi `account`) → hủy hết: mật khẩu cũ còn dùng được, phiên không bị thu hồi."""
    name, uid, _ = await account(db_test, flagged=True)

    async def boom(*_a: Any, **_k: Any) -> None:
        raise RuntimeError("giả lỗi giữa transaction")

    monkeypatch.setattr(password_service, "_clear_sessions", boom)
    with pytest.raises(RuntimeError):
        await auth_service.set_password(db_test, str(uid), NEW, NOW)
    monkeypatch.undo()
    user = await db_test["user"].find_one({"_id": uid})
    assert user is not None and user["passwordVersion"] == 4 and user["mustChangePassword"] is True
    assert await db_test["auth_sessions"].count_documents({"userId": uid}) == 1
    await db_test["loginlocks"].delete_many({"username": name})
    assert (await login(db_test, name, OLD, f"ip-{ObjectId()}", NOW))["ok"]


async def test_old_sessions_without_version_still_work(client: AsyncClient, db_test: AsyncDatabase[Doc]) -> None:
    """Phiên / tài khoản có từ TRƯỚC giai đoạn 11 (không có `passwordVersion`) vẫn dùng được sau khi deploy."""
    api = await login_as(client, db_test, "student")
    await db_test["auth_sessions"].update_many({"userId": api.oid}, {"$unset": {"passwordVersion": ""}})
    assert (await api.raw("GET", "/me/profile")).status_code == 200
