"""Ứng dụng FastAPI của Ntt.site — backend nghiệp vụ (Next.js chỉ còn giao diện + Server Action mỏng).

Chạy dev: `npm run be:dev` (hoặc `npm run dev` bật cả Next lẫn API).
"""

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.api.middleware import InternalKeyMiddleware
from app.api.routers import (
    admin_catalog,
    admin_class_sections,
    admin_courses,
    admin_dashboard,
    admin_news,
    admin_periods,
    admin_preferences,
    admin_semesters,
    admin_tuition,
    admin_users,
    assistant,
    auth,
    enrollment,
    health,
    lecturer,
    me,
    me_payments,
    me_preferences,
    password_reset,
    payments_ipn,
    public,
)
from app.assistant.gemini import close_shared_client
from app.core.config import settings
from app.core.db import close_client, get_database
from app.core.result import ApiError, err
from app.repositories.indexes import ensure_indexes

logger = logging.getLogger("lo_trinh")

# Thông báo mặc định theo mã HTTP (thân phản hồi luôn là envelope tiếng Việt)
HTTP_CODES: dict[int, tuple[str, str]] = {
    400: ("BAD_REQUEST", "Yêu cầu không hợp lệ."),
    401: ("UNAUTHENTICATED", "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại."),
    403: ("FORBIDDEN", "Bạn không có quyền thực hiện thao tác này."),
    404: ("NOT_FOUND", "Không tìm thấy dữ liệu."),
    405: ("METHOD_NOT_ALLOWED", "Phương thức không được hỗ trợ."),
    429: ("RATE_LIMITED", "Bạn thao tác quá nhanh. Vui lòng thử lại sau ít phút."),
}


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    await ensure_indexes(get_database())
    yield
    await close_shared_client()  # httpx tới Google (Trợ lý AI)
    await close_client()


_is_production = settings.node_env == "production"
# Production: tắt /docs, /openapi.json (không công bố toàn bộ API qua /api/py/*). Dev: bật để tra cứu.
app = FastAPI(
    title="Ntt.site API",
    version="0.1.0",
    lifespan=lifespan,
    docs_url=None if _is_production else "/docs",
    redoc_url=None,
    openapi_url=None if _is_production else "/openapi.json",
    # KHÔNG tự chuyển hướng "/x/" → "/x": id "." bị URL chuẩn hóa thành "/x/" sẽ trúng route DANH SÁCH (review T6.04)
    redirect_slashes=False,
)
app.add_middleware(InternalKeyMiddleware)


@app.exception_handler(ApiError)
async def api_error_handler(_request: Request, exc: ApiError) -> JSONResponse:
    return JSONResponse(err(exc.error, exc.code), status_code=exc.status_code)


@app.exception_handler(RequestValidationError)
async def validation_handler(_request: Request, exc: RequestValidationError) -> JSONResponse:
    body = err("Dữ liệu không hợp lệ. Vui lòng kiểm tra lại.", "VALIDATION")
    # Chỉ trả vị trí + loại lỗi của từng trường (không vọng lại dữ liệu người dùng gửi)
    body["details"] = [{"loc": list(e.get("loc", ())), "type": e.get("type")} for e in exc.errors()]
    return JSONResponse(body, status_code=422)


@app.exception_handler(StarletteHTTPException)
async def http_error_handler(_request: Request, exc: StarletteHTTPException) -> JSONResponse:
    code, message = HTTP_CODES.get(exc.status_code, ("HTTP_ERROR", "Yêu cầu không thực hiện được."))
    # Starlette/FastAPI tự điền câu tiếng Anh ("Not Found", "Not authenticated"…) → luôn dùng câu tiếng Việt.
    # Lỗi nghiệp vụ có câu riêng thì dùng `ApiError`, không dùng HTTPException.
    if exc.status_code == 404:
        # 404 ở đây = KHÔNG CÓ ĐƯỜNG DẪN (gõ sai path) — khác `ApiError(404, …, "NOT_FOUND")` của service.
        # Phía Next `apiGetOrNull` chỉ đổi NOT_FOUND thành null → sai path không bị nuốt thành "không có dữ liệu".
        code = "ROUTE_NOT_FOUND"
    return JSONResponse(err(message, code), status_code=exc.status_code, headers=exc.headers)


@app.exception_handler(Exception)
async def unexpected_handler(request: Request, exc: Exception) -> JSONResponse:
    # Ghi log đầy đủ ở server, KHÔNG lộ stack ra phản hồi
    logger.exception("Lỗi không lường trước ở %s %s", request.method, request.url.path, exc_info=exc)
    return JSONResponse(err("Có lỗi máy chủ. Vui lòng thử lại sau.", "INTERNAL"), status_code=500)


for module in (
    health,
    auth,
    password_reset,
    enrollment,
    public,
    me,
    assistant,
    lecturer,
    admin_dashboard,
    admin_courses,
    admin_semesters,
    admin_tuition,
    admin_periods,
    admin_class_sections,
    admin_users,
    admin_catalog,
    admin_news,
    me_preferences,
    admin_preferences,
    me_payments,
    payments_ipn,
):
    app.include_router(module.router)
