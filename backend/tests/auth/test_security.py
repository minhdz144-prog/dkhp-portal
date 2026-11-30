"""Mật khẩu: tương thích 2 chiều với Better Auth (không phải migrate dữ liệu) + chính sách khóa tạm."""

import json
import shutil
import subprocess
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from app.core.security import hash_password_sync, hash_token, verify_password, verify_password_sync
from app.domain.lockout import MAX_FAILED, check_lock, format_retry_after, register_failure

REPO = Path(__file__).resolve().parents[3]
VECTORS = json.loads((REPO / "backend/tests/fixtures/better_auth_hashes.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize("vector", VECTORS, ids=[v["password"] for v in VECTORS])
def test_verifies_hash_created_by_better_auth(vector: dict[str, str]) -> None:
    assert verify_password_sync(vector["hash"], vector["password"]) is True
    assert verify_password_sync(vector["hash"], vector["password"] + "x") is False


def test_nfkc_normalization_like_better_auth() -> None:
    # "①" (U+2460) chuẩn hóa NFKC thành "1" — Better Auth cũng chuẩn hóa → 2 cách gõ cùng 1 mật khẩu
    stored = hash_password_sync("abc①")
    assert verify_password_sync(stored, "abc1") is True


def test_hash_format_matches_better_auth() -> None:
    salt, key = hash_password_sync("LoTrinh@2026").split(":")
    assert len(salt) == 32 and len(key) == 128
    assert hash_password_sync("a") != hash_password_sync("a")  # muối ngẫu nhiên


@pytest.mark.skipif(
    shutil.which("node") is None or not (REPO / "node_modules/@better-auth/utils").exists(),
    reason="T6.06 đã gỡ Better Auth — chiều Node đọc hash của Python đã kiểm khi còn thư viện (T6.02);"
    " chiều Python đọc hash do Better Auth tạo vẫn kiểm bằng fixture",
)
def test_better_auth_verifies_hash_created_by_python() -> None:
    stored = hash_password_sync("Mật khẩu Python ①")
    script = (
        "const {verifyPassword}=require('./node_modules/@better-auth/utils/dist/password.cjs');"
        "verifyPassword(process.argv[1],process.argv[2]).then(r=>process.stdout.write(String(r)))"
    )
    out = subprocess.run(
        ["node", "-e", script, stored, "Mật khẩu Python ①"], cwd=REPO, capture_output=True, text=True, timeout=60
    )
    assert out.stdout == "true", out.stderr


async def test_unknown_account_still_costs_one_scrypt() -> None:
    assert await verify_password(None, "bất kỳ") is False


def test_token_hash_is_sha256_hex() -> None:
    assert len(hash_token("abc")) == 64
    assert hash_token("abc") != hash_token("abd")


# ---------------------------------------------------------------- khóa tạm (dịch auth-lockout.test.ts)

T0 = datetime(2026, 11, 11, 3, 0, tzinfo=UTC)


def test_no_state_not_locked() -> None:
    assert check_lock(None, T0) == {"locked": False, "retryAfterSeconds": 0}


def test_locks_after_max_failures() -> None:
    state = None
    for i in range(MAX_FAILED):
        state = register_failure(state, T0 + timedelta(minutes=i))
    assert state is not None and state["failedCount"] == MAX_FAILED
    # lần sai thứ 5 ở phút 4 → khóa tới phút 19; kiểm ở phút 5 → còn 14 phút
    lock = check_lock(state, T0 + timedelta(minutes=MAX_FAILED))
    assert lock["locked"] is True
    assert format_retry_after(lock["retryAfterSeconds"]) == "14 phút"


def test_four_failures_do_not_lock() -> None:
    state = None
    for i in range(MAX_FAILED - 1):
        state = register_failure(state, T0 + timedelta(minutes=i))
    assert state is not None and state.get("lockedUntil") is None


def test_failure_outside_window_restarts_count() -> None:
    state = register_failure(None, T0)
    state = register_failure(state, T0 + timedelta(minutes=16))
    assert state["failedCount"] == 1


def test_lock_expires() -> None:
    state = None
    for _ in range(MAX_FAILED):
        state = register_failure(state, T0)
    assert check_lock(state, T0 + timedelta(minutes=15))["locked"] is False  # đúng hạn = hết khóa
    # sai tiếp sau khi hết khóa → đếm lại từ 1
    assert register_failure(state, T0 + timedelta(minutes=15, seconds=1))["failedCount"] == 1


def test_retry_after_rounds_up_minutes() -> None:
    assert format_retry_after(1) == "1 phút"
    assert format_retry_after(61) == "2 phút"
    assert format_retry_after(0) == "1 phút"
