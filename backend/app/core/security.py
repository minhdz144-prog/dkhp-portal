"""Mật khẩu + token phiên.

MẬT KHẨU giữ NGUYÊN định dạng của Better Auth (`node_modules/@better-auth/utils/dist/password.cjs`):
  `"<salt hex 32 ký tự>:<khóa hex 128 ký tự>"`, scrypt N=16384 r=16 p=1 dkLen=64, mật khẩu chuẩn hóa NFKC,
  salt dùng NGUYÊN chuỗi hex (không giải mã) làm muối.
→ Không phải migrate: mọi tài khoản do seed/Better Auth tạo đăng nhập được;
  hash do Python tạo Better Auth cũng đọc được.

TOKEN PHIÊN: 32 byte ngẫu nhiên (cookie `lt_session`); DB chỉ lưu SHA-256 → lộ DB không dùng lại được phiên.

scrypt tốn ~32 MiB RAM + hàng chục ms CPU → chạy trong thread (`anyio.to_thread`) để không chặn event loop
khi nhiều người đăng nhập cùng lúc (Red Team R6).
"""

import hashlib
import hmac
import secrets
import unicodedata

import anyio

SCRYPT_N = 16384
SCRYPT_R = 16
SCRYPT_P = 1
SCRYPT_DKLEN = 64
_MAXMEM = 128 * SCRYPT_N * SCRYPT_R * 2  # như Better Auth (64 MiB)

# Hash giả để so sánh khi tên đăng nhập không tồn tại → thời gian phản hồi như nhau (chống dò tài khoản)
_DUMMY_HASH = "0" * 32 + ":" + "0" * 128


def _derive(password: str, salt: str) -> bytes:
    return hashlib.scrypt(
        unicodedata.normalize("NFKC", password).encode("utf-8"),
        salt=salt.encode("utf-8"),
        n=SCRYPT_N,
        r=SCRYPT_R,
        p=SCRYPT_P,
        dklen=SCRYPT_DKLEN,
        maxmem=_MAXMEM,
    )


def hash_password_sync(password: str) -> str:
    salt = secrets.token_hex(16)
    return f"{salt}:{_derive(password, salt).hex()}"


def verify_password_sync(stored: str, password: str) -> bool:
    salt, _, key = stored.partition(":")
    if not salt or not key:
        return False
    return hmac.compare_digest(_derive(password, salt).hex(), key)


# Mỗi lần scrypt tốn ~32 MiB RAM. Thread pool mặc định của anyio cho 40 luồng → bị dồn dập đăng nhập có thể ngốn
# ~1,3 GB (máy chủ serverless thường 1–2 GB). Giới hạn 8 lần scrypt cùng lúc; lượt dư xếp hàng (không chặn event loop).
SCRYPT_CONCURRENCY = 8
_scrypt_limiter: anyio.CapacityLimiter | None = None


def _limiter() -> anyio.CapacityLimiter:
    # Tạo lười trong event loop đang chạy (anyio không cho tạo lúc import module)
    global _scrypt_limiter
    if _scrypt_limiter is None:
        _scrypt_limiter = anyio.CapacityLimiter(SCRYPT_CONCURRENCY)
    return _scrypt_limiter


async def hash_password(password: str) -> str:
    return await anyio.to_thread.run_sync(hash_password_sync, password, limiter=_limiter())


async def verify_password(stored: str | None, password: str) -> bool:
    """So khớp mật khẩu; `stored=None` (không có tài khoản) vẫn tốn đúng 1 lần scrypt rồi trả False."""
    ok = await anyio.to_thread.run_sync(verify_password_sync, stored or _DUMMY_HASH, password, limiter=_limiter())
    return ok and stored is not None


def new_session_token() -> str:
    return secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()
