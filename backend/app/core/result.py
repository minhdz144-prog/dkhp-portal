"""Envelope kết quả — y hệt `src/types/result.ts`: `{ok: true, data} | {ok: false, error, code}`.

Lỗi nghiệp vụ trả HTTP 200 + `ok: false` (UI hiển thị câu tiếng Việt); lỗi phân quyền/không tìm thấy
dùng `ApiError` → mã HTTP tương ứng nhưng thân vẫn là envelope.
"""

from typing import Any


def ok(data: Any = None) -> dict[str, Any]:
    return {"ok": True, "data": data}


def err(error: str, code: str | None = None) -> dict[str, Any]:
    return {"ok": False, "error": error, "code": code}


class ApiError(Exception):
    """Lỗi có mã HTTP (401/403/404/429…) — exception handler đổi thành envelope tiếng Việt."""

    def __init__(self, status_code: int, error: str, code: str) -> None:
        super().__init__(error)
        self.status_code = status_code
        self.error = error
        self.code = code
