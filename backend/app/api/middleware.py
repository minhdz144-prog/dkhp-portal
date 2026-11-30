"""Chặn mọi yêu cầu GHI không có khóa nội bộ (thay cho CSRF ở tầng API).

Trình duyệt có thể chạm FastAPI qua rewrites `/api/py/*` (dùng cho tải tệp), nhưng không biết
`X-Internal-Key` → không gọi ghi thẳng được; CSRF vẫn do Server Action của Next chặn (kiểm tra Origin).
Viết dạng ASGI thuần (không BaseHTTPMiddleware) và chạy TRƯỚC định tuyến → áp cho mọi đường dẫn.

⚠ QUY ƯỚC: endpoint GET KHÔNG BAO GIỜ thay đổi dữ liệu — GET không cần khóa và trình duyệt chạm được qua
`/api/py/*` kèm cookie SameSite=Lax (cùng site).
"""

import json

from starlette.requests import Request
from starlette.types import ASGIApp, Receive, Scope, Send

from app.api.deps import SAFE_METHODS, has_internal_key
from app.core.result import err


class InternalKeyMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http" and scope["method"] not in SAFE_METHODS and not has_internal_key(Request(scope)):
            body = json.dumps(
                err("Yêu cầu không hợp lệ: thao tác ghi chỉ được gửi từ máy chủ ứng dụng.", "FORBIDDEN"),
                ensure_ascii=False,
            ).encode()
            await send(
                {
                    "type": "http.response.start",
                    "status": 403,
                    "headers": [(b"content-type", b"application/json; charset=utf-8")],
                }
            )
            await send({"type": "http.response.body", "body": body})
            return
        await self.app(scope, receive, send)
