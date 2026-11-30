"""Trợ lý AI của sinh viên — `/me/assistant/*` (chỉ SV; dưới `/me` nên tự được `tests/test_rbac_sweep.py` rà 401/403).

Mọi dữ liệu theo SV của PHIÊN (không nhận id người dùng). Ghi (POST/PUT/DELETE) cần khóa nội bộ như mọi route ghi khác
(middleware). `POST /messages` trả **NDJSON** (1 sự kiện JSON / dòng): lỗi kiểm tra rẻ → envelope thường + mã HTTP
(chưa mở luồng); đã mở luồng (200) → lỗi là sự kiện `error`.
"""

import json
from collections.abc import AsyncIterator, Awaitable, Callable
from datetime import datetime
from typing import Annotated, Any

import anyio
from fastapi import APIRouter, Depends, Query
from fastapi.responses import JSONResponse
from pymongo.asynchronous.database import AsyncDatabase
from starlette.responses import StreamingResponse
from starlette.types import Send

from app.api.deps import get_db, get_llm, get_now, require_role
from app.assistant import consent, orchestrator, quota
from app.assistant.llm import LlmProvider
from app.assistant.repo import DbRepo, view_message
from app.assistant.schemas import AskBody, ConsentBody, RatingBody
from app.core.config import settings
from app.core.db import Doc
from app.core.result import ApiError, err, ok
from app.schemas.auth import CurrentUser
from app.schemas.common import iso_js, to_object_id

router = APIRouter(prefix="/me/assistant", tags=["assistant"])

DbDep = Annotated[AsyncDatabase[Doc], Depends(get_db)]
NowDep = Annotated[datetime, Depends(get_now)]
StudentDep = Annotated[CurrentUser, Depends(require_role("student"))]
LlmDep = Annotated[LlmProvider | None, Depends(get_llm)]

NDJSON_HEADERS = {"Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no"}


def ndjson_line(event: dict[str, Any]) -> bytes:
    return (json.dumps(event, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8")


class NdjsonResponse(StreamingResponse):
    """Bảo đảm dọn dẹp NGAY khi response kết thúc vì bất kỳ lý do gì.

    Ngắt kết nối lúc luồng đang đứng ở `yield` (chờ gửi) → Starlette hủy task gửi, generator bị BỎ LẠI ở `yield` và chỉ
    được đóng khi bộ gom rác chạy (thời điểm không xác định) → khóa có thể kẹt tới 90 s. Ở đây `aclose()` ngay
    (che chắn).
    """

    media_type = "application/x-ndjson"

    def __init__(
        self,
        content: AsyncIterator[bytes],
        *,
        headers: dict[str, str] | None = None,
        on_abandon: Callable[[], Awaitable[None]] | None = None,
    ) -> None:
        super().__init__(content, headers=headers)
        self.on_abandon = on_abandon

    async def stream_response(self, send: Send) -> None:
        try:
            await super().stream_response(send)
        finally:
            with anyio.CancelScope(shield=True), anyio.move_on_after(10):
                aclose = getattr(self.body_iterator, "aclose", None)
                if aclose is not None:
                    await aclose()
                # Luồng CHƯA từng chạy (hủy ngay lúc gửi http.response.start — review L3) → `finally` của lượt hỏi
                # không bao giờ chạy → tự nhả khóa + hoàn lượt mà `prepare` đã lấy
                if self.on_abandon is not None:
                    await self.on_abandon()


async def _encode(events: AsyncIterator[dict[str, Any]], flag: dict[str, bool] | None = None) -> AsyncIterator[bytes]:
    if flag is not None:
        flag["started"] = True
    try:
        async for ev in events:
            yield ndjson_line(ev)
    finally:
        with anyio.CancelScope(shield=True), anyio.move_on_after(10):
            aclose = getattr(events, "aclose", None)
            if aclose is not None:
                await aclose()


async def _replay(events: list[dict[str, Any]]) -> AsyncIterator[dict[str, Any]]:
    for ev in events:
        yield ev


def _refusal(r: orchestrator.Refusal) -> JSONResponse:
    body = err(r.message, r.code)
    if r.retry_after is not None:
        body["retryAfter"] = r.retry_after
    return JSONResponse(body, status_code=r.status)


@router.get("/status")
async def status(user: StudentDep, db: DbDep, now: NowDep, llm: LlmDep) -> dict[str, Any]:
    uid = to_object_id(user["id"])
    assert uid is not None
    q = await quota.read_status(db, uid, now)
    c = await consent.get(db, uid)
    version = c.get("version") if c else None
    return ok(
        {
            "enabled": llm is not None and q["enabled"],
            "consent": {
                "granted": version == settings.ai_consent_version and bool(c and c.get("ageConfirmed")),
                "version": version,
                "current": settings.ai_consent_version,
            },
            "quota": {k: q[k] for k in ("usedToday", "perDay", "globalExhausted")},
        }
    )


@router.post("/consent")
async def grant_consent(user: StudentDep, db: DbDep, now: NowDep, body: ConsentBody) -> dict[str, Any]:
    if body.version != settings.ai_consent_version:
        raise ApiError(
            409, "Nội dung điều khoản đã thay đổi. Vui lòng tải lại trang rồi đồng ý lại.", "AI_CONSENT_OUTDATED"
        )
    await consent.grant(db, user, body.version, age_confirmed=body.ageConfirmed, now=now)
    return ok({"version": body.version})


@router.delete("/consent")
async def withdraw_consent(
    user: StudentDep, db: DbDep, delete_history: Annotated[bool, Query(alias="deleteHistory")] = False
) -> dict[str, Any]:
    await consent.withdraw(db, user, delete_history=delete_history)
    return ok({"deleteHistory": delete_history})


@router.get("/conversations")
async def list_conversations(user: StudentDep, db: DbDep) -> dict[str, Any]:
    uid = to_object_id(user["id"])
    assert uid is not None
    rows = await DbRepo(db).list_owned(uid)
    return ok(
        [
            {"id": str(r["_id"]), "title": r["title"], "updatedAt": iso_js(r["updatedAt"]), "turns": r["turns"]}
            for r in rows
        ]
    )


def _not_found() -> ApiError:
    return ApiError(404, "Không tìm thấy cuộc trò chuyện.", "NOT_FOUND")


@router.get("/conversations/{conversation_id}")
async def get_conversation(user: StudentDep, db: DbDep, now: NowDep, conversation_id: str) -> dict[str, Any]:
    uid = to_object_id(user["id"])
    assert uid is not None
    conv = await DbRepo(db).get_owned(uid, conversation_id)
    if conv is None:
        raise _not_found()
    return ok(
        {
            "id": str(conv["_id"]),
            "title": conv["title"],
            "updatedAt": iso_js(conv["updatedAt"]),
            "messages": [view_message(m, now, settings.ai_lock_ttl_s) for m in conv.get("messages", [])],
        }
    )


@router.delete("/conversations/{conversation_id}")
async def delete_conversation(user: StudentDep, db: DbDep, conversation_id: str) -> dict[str, Any]:
    uid = to_object_id(user["id"])
    assert uid is not None
    if not await DbRepo(db).delete_owned(uid, conversation_id):
        raise _not_found()
    return ok(None)


@router.delete("/conversations")
async def delete_all_conversations(user: StudentDep, db: DbDep) -> dict[str, Any]:
    uid = to_object_id(user["id"])
    assert uid is not None
    return ok({"deleted": await DbRepo(db).delete_all(uid)})


@router.put("/messages/{message_id}/rating")
async def rate_message(user: StudentDep, db: DbDep, message_id: str, body: RatingBody) -> dict[str, Any]:
    uid = to_object_id(user["id"])
    assert uid is not None
    rating = None if body.value == 0 else {"value": body.value, "reason": body.reason if body.value == -1 else None}
    if not await DbRepo(db).set_rating(uid, message_id, rating):
        raise ApiError(404, "Không tìm thấy câu trả lời.", "NOT_FOUND")
    return ok(rating)


@router.post("/messages", response_model=None)
async def ask(user: StudentDep, db: DbDep, now: NowDep, llm: LlmDep, body: AskBody) -> JSONResponse | NdjsonResponse:
    prepared = await orchestrator.prepare(db, user, body, now, llm, DbRepo(db))
    if isinstance(prepared, orchestrator.Refusal):
        return _refusal(prepared)
    if isinstance(prepared, orchestrator.Replay):
        return NdjsonResponse(_encode(_replay(prepared.events)), headers=NDJSON_HEADERS)
    turn = prepared
    flag = {"started": False}

    async def abandon() -> None:
        if flag["started"] or turn.token is None:
            return
        await quota.release(db, turn.uid, turn.token)
        await quota.refund_user_day(db, turn.uid, turn.now)

    return NdjsonResponse(_encode(orchestrator.stream_turn(turn), flag), headers=NDJSON_HEADERS, on_abandon=abandon)
