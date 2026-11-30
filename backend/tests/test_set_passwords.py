"""`testkit set-passwords` (T10.06): đổi mật khẩu MỌI tài khoản trên DB bản deploy (README công khai mật khẩu mẫu → ~300
tài khoản đốt được hạn mức Trợ lý AI dùng chung). Chạy trên DB kiểm thử giả lập `dkhp_prod`; từ chối DB dev `dkhp`."""

from collections.abc import AsyncIterator
from datetime import UTC, datetime
from pathlib import Path

import pytest
from pymongo.asynchronous.database import AsyncDatabase

from app.core.db import Doc
from app.scripts import testkit
from app.services.auth_service import login

OLD = "MatKhauMau@2026"


@pytest.fixture
async def pw_db(db_test: AsyncDatabase[Doc]) -> AsyncIterator[AsyncDatabase[Doc]]:
    """DB RIÊNG (lệnh thu hồi MỌI phiên — không được đụng phiên của các test khác trên dkhp_pytest)."""
    db = db_test.client[f"{db_test.name}_pw"]
    for col in await db.list_collection_names():
        await db.drop_collection(col)
    yield db
    for col in await db.list_collection_names():
        await db.drop_collection(col)


async def test_all_passwords_changed_keep_respected_sessions_revoked(pw_db: AsyncDatabase[Doc], tmp_path: Path) -> None:
    db_test = pw_db
    rows = [{"username": f"zzpw{i}", "name": f"ZZ đổi mật khẩu {i}", "role": "student"} for i in range(3)]
    ids = await testkit.create_accounts(db_test, rows, OLD)
    now = datetime.now(UTC)
    for uid in ids.values():
        from bson import ObjectId

        await db_test["auth_sessions"].insert_one({"tokenHash": f"zz-{uid}", "userId": ObjectId(uid), "expiresAt": now})
    out = tmp_path / "mat-khau.txt"
    try:
        res = await testkit.set_passwords(db_test, {"zzpw0": "GiuLai@2026"}, out)
        assert res["kept"] == ["zzpw0"] and res["updated"] == 3 and res["sessionsRevoked"] == 3 and res["skipped"] == []
        lines = dict(line.split("\t") for line in out.read_text(encoding="utf-8").splitlines() if line)
        assert lines["zzpw0"] == "GiuLai@2026"
        assert len({lines["zzpw1"], lines["zzpw2"], OLD}) == 3  # ngẫu nhiên, khác mật khẩu cũ
        # đăng nhập: mật khẩu cũ hết dùng được, mật khẩu mới dùng được
        assert (await login(db_test, "zzpw1", OLD, "zz-ip-1", now))["ok"] is False
        assert (await login(db_test, "zzpw1", lines["zzpw1"], "zz-ip-2", now))["ok"] is True
        assert (await login(db_test, "zzpw0", "GiuLai@2026", "zz-ip-3", now))["ok"] is True
        # phiên cũ bị thu hồi (ai đang đăng nhập bằng mật khẩu mẫu phải đăng nhập lại)
        assert await db_test["auth_sessions"].count_documents({"tokenHash": {"$regex": "^zz-"}}) == 0
    finally:
        await testkit.delete_accounts(db_test, [r["username"] for r in rows])


async def test_refuses_dev_db_and_unknown_keep(pw_db: AsyncDatabase[Doc], tmp_path: Path) -> None:
    with pytest.raises(SystemExit, match="dkhp"):
        await testkit.run(["set-passwords", "--db", "dkhp"])
    with pytest.raises(SystemExit):
        await testkit.run(["set-passwords"])  # thiếu --db: không bao giờ tự chọn DB
    with pytest.raises(SystemExit, match="khong-co-ai"):
        await testkit.set_passwords(pw_db, {"khong-co-ai": "x"}, tmp_path / "x.txt")
