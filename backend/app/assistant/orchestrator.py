"""BỘ ĐIỀU PHỐI 1 câu hỏi của Trợ lý AI.

`prepare()` — kiểm tra RẺ, KHÔNG trừ lượt (lỗi ở đây → envelope HTTP thường, chưa mở luồng):
  che dãy ≥ 9 chữ số → đồng ý đúng phiên bản → clientId đã có câu trả lời (phát lại, không gọi model)
  → hội thoại của mình → ≤ 40 tin → `quota.acquire` (khóa có chủ + lượt SV).
`stream_turn()` — luồng sự kiện NDJSON (đã gửi 200 → lỗi là sự kiện `error`):
  lưu câu hỏi + tin trợ lý GIỮ CHỖ `streaming` → `start` → vòng ≤ 4 lượt gọi model (MỖI request trừ 1 lượt
  toàn hệ thống; lượt cuối ép `tool_choice: none`) ⇄ 7 công cụ chỉ đọc → lọc → cờ mã → lưu → `done`.
  Hạn tổng 45 s (< maxDuration 60 s của Next < khóa 90 s), canh ở TỪNG `await` (không bọc `yield` trong
  cancel scope).

⚠ HỦY (Dừng / đóng tab — red team #1): Starlette chạy luồng trong task group của anyio; ngắt kết nối hủy cả
nhóm và anyio hủy LẶP LẠI mọi `await` sau đó → dọn dẹp (lưu "đã dừng" phần đã chảy + nhả khóa) PHẢI nằm trong
`CancelScope(shield=True)` + `move_on_after(5)`. Kiểm bằng ngắt kết nối THẬT (`tests/assistant/test_disconnect.py`).
Log: model, công cụ, số lượt gọi, độ trễ, token, kết thúc — KHÔNG nội dung, KHÔNG userId / id hội thoại.
"""

import logging
import secrets
import time
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any, Literal

import anyio
from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase

from app.assistant import consent, quota
from app.assistant.grounding import is_grounded_codes
from app.assistant.llm import (
    ChatMessage,
    Finish,
    LlmError,
    LlmEvent,
    LlmProvider,
    LlmRequest,
    TextDelta,
    ToolCall,
    ToolResult,
    ToolRound,
)
from app.assistant.masking import mask_digits
from app.assistant.prompt import PROMPT_VERSION, build_system_prompt
from app.assistant.repo import ConversationRepo, new_message_id, view_message
from app.assistant.sanitize import sanitize_answer
from app.assistant.schemas import AskBody
from app.assistant.tools import KNOWN_TOOLS, TOOL_DECLARATIONS, ToolContext, run_tool
from app.core.config import settings
from app.core.db import Doc
from app.domain.datetime_vn import format_datetime_vn
from app.schemas.auth import CurrentUser

logger = logging.getLogger("lo_trinh.assistant")

type Mode = Literal["normal", "eval"]
MAX_MESSAGES = 40
TITLE_CHARS = 60
EMPTY_ANSWER = "Mình chưa có câu trả lời cho câu này. Bạn thử hỏi cụ thể hơn nhé."

# Mã → (câu tiếng Việt, có nút Thử lại). Bảng ở researcher-03 mục 4.4 (chữ tự viết).
ERRORS: dict[str, tuple[str, bool]] = {
    "AI_DISABLED": ("Trợ lý AI đang tạm ngưng. Bạn vẫn xem được mọi thông tin ở các trang của mục Sinh viên.", False),
    "AI_CONSENT_REQUIRED": ("Bạn cần đồng ý điều khoản dùng Trợ lý AI trước khi hỏi.", False),
    "AI_CONVERSATION_FULL": ("Cuộc trò chuyện này đã dài. Bắt đầu cuộc mới để hỏi tiếp nhé.", False),
    "AI_BUSY": ("Trợ lý đang trả lời câu trước của bạn. Đợi xong hoặc bấm Dừng rồi hỏi tiếp nhé.", False),
    "AI_RATE_LIMITED": ("Trợ lý đang nhận nhiều câu hỏi. Bạn thử lại sau ít phút nhé.", True),
    "AI_USER_DAILY_LIMIT": ("Bạn đã dùng hết lượt hỏi hôm nay. Lượt hỏi mở lại lúc 0:00.", False),
    "AI_GLOBAL_DAILY_LIMIT": (
        "Trợ lý đã hết lượt dùng chung hôm nay, mở lại vào khoảng 15:00 (giờ Việt Nam). "
        "Trong lúc chờ, bạn xem trực tiếp các trang Kết quả "
        "học tập, Thời khóa biểu, Đăng ký học phần nhé.",
        False,
    ),
    "AI_QUOTA_EXHAUSTED": ("Trợ lý đã hết lượt dùng chung hôm nay, mở lại vào khoảng 15:00 (giờ Việt Nam).", False),
    "AI_BLOCKED": ("Câu hỏi này không được xử lý. Bạn thử hỏi lại về việc học của mình nhé.", False),
    "AI_UNAVAILABLE": ("Trợ lý tạm thời không phản hồi. Bạn thử lại nhé.", True),
    "AI_TIMEOUT": ("Trợ lý trả lời quá lâu nên đã dừng. Bạn thử lại nhé.", True),
    "AI_INTERRUPTED": ("Câu trả lời trước bị gián đoạn. Bạn hỏi lại nhé.", True),
    "AI_ERROR": ("Có lỗi khi trả lời. Bạn thử lại nhé.", True),
}
HTTP_STATUS = {
    "AI_DISABLED": 503,
    "AI_CONSENT_REQUIRED": 403,
    "NOT_FOUND": 404,
    "AI_CONVERSATION_FULL": 409,
    "AI_BUSY": 409,
    "AI_RATE_LIMITED": 429,
    "AI_USER_DAILY_LIMIT": 429,
    "AI_GLOBAL_DAILY_LIMIT": 429,
}
_KIND_TO_CODE = {
    "rate_limited": "AI_RATE_LIMITED",
    "quota_exhausted": "AI_QUOTA_EXHAUSTED",
    "safety": "AI_BLOCKED",
    "timeout": "AI_TIMEOUT",
    "unavailable": "AI_UNAVAILABLE",
    "malformed": "AI_UNAVAILABLE",
    "bad_request": "AI_ERROR",
    "auth": "AI_ERROR",
}


def _deadline_s() -> float:
    return settings.ai_turn_deadline_s


def _clock() -> datetime:
    """Giờ THẬT lúc gọi model (review L2): 1 câu kéo dài tới 45 s → không trừ lượt/phút vào mốc giờ lúc bắt đầu câu."""
    return datetime.now(UTC)


def error_event(code: str) -> dict[str, Any]:
    message, retry = ERRORS.get(code, ERRORS["AI_ERROR"])
    return {"t": "error", "code": code, "message": message, "retry": retry}


@dataclass(frozen=True)
class Refusal:
    status: int
    code: str
    message: str
    retry_after: int | None = None


def refuse(code: str, retry_after: int | None = None) -> Refusal:
    return Refusal(
        HTTP_STATUS.get(code, 400), code, ERRORS.get(code, ("Không tìm thấy dữ liệu.", False))[0], retry_after
    )


@dataclass(frozen=True)
class Replay:
    events: list[dict[str, Any]]


@dataclass
class Turn:
    db: AsyncDatabase[Doc]
    actor: CurrentUser
    uid: ObjectId
    llm: LlmProvider
    repo: ConversationRepo
    now: datetime
    question: str  # đã che số
    masked: bool
    client_id: str
    conv_id: str | None
    title: str
    history: list[ChatMessage]
    token: str | None  # None ở chế độ đánh giá (không giữ khóa SV)
    mode: Mode = "normal"
    message_id: str = field(default_factory=new_message_id)
    trace: dict[str, Any] | None = None  # chế độ đánh giá: ghi công cụ + tham số + số đo


class _Denied(Exception):
    def __init__(self, fail: quota.Fail) -> None:
        super().__init__(fail.code)
        self.fail = fail


def _history(conv: Doc, now: datetime) -> list[ChatMessage]:
    """≤ N lượt hỏi/đáp GẦN NHẤT, CHỈ chữ. Cặp có câu trả lời hỏng/rỗng bị bỏ CẢ cặp → không có 2 tin hỏi liền nhau."""
    msgs = conv.get("messages", [])
    pairs: list[tuple[str, str]] = []
    for i in range(len(msgs) - 1):
        q, a = msgs[i], msgs[i + 1]
        if q["role"] != "user" or a["role"] != "assistant":
            continue
        view = view_message(a, now, settings.ai_lock_ttl_s)
        if view["status"] in ("done", "stopped") and view["text"].strip():
            pairs.append((q["text"], view["text"]))
    out: list[ChatMessage] = []
    for q, a in pairs[-settings.ai_history_turns :] if settings.ai_history_turns > 0 else []:
        out.extend([ChatMessage("user", q), ChatMessage("model", a)])
    return out


def _replay(conv: Doc, client_id: str, now: datetime) -> Replay | Refusal:
    msgs = conv.get("messages", [])
    idx = next((i for i, m in enumerate(msgs) if m.get("clientId") == client_id), None)
    answer = msgs[idx + 1] if idx is not None and idx + 1 < len(msgs) else None
    start = {
        "t": "start",
        "conversationId": str(conv["_id"]),
        "messageId": answer["id"] if answer else "",
        "title": conv.get("title", ""),
        "masked": bool(msgs[idx].get("masked")) if idx is not None else False,
    }
    if answer is None:
        return Replay([start, error_event("AI_INTERRUPTED")])
    view = view_message(answer, now, settings.ai_lock_ttl_s)
    if view["status"] == "streaming":
        return refuse("AI_BUSY")
    if view["status"] != "done":
        return Replay([start, error_event("AI_INTERRUPTED")])
    done = {
        "t": "done",
        "messageId": answer["id"],
        "text": view["text"],
        "cards": view["cards"],
        "sources": view["sources"],
        "grounded": view["grounded"],
    }
    return Replay([start, done])


async def prepare(
    db: AsyncDatabase[Doc],
    actor: CurrentUser,
    body: AskBody,
    now: datetime,
    llm: LlmProvider | None,
    repo: ConversationRepo,
    mode: Mode = "normal",
) -> Turn | Refusal | Replay:
    s = settings
    if llm is None:
        return refuse("AI_DISABLED")
    uid = ObjectId(actor["id"])
    question, masked = mask_digits(body.text)
    if mode != "eval" and not await consent.is_current(db, uid, s.ai_consent_version):
        return refuse("AI_CONSENT_REQUIRED")
    prior = await repo.find_by_client_id(uid, body.clientId)
    if prior is not None:
        return _replay(prior, body.clientId, now)
    conv: Doc | None = None
    if body.conversationId:
        conv = await repo.get_owned(uid, body.conversationId)
        if conv is None:
            return Refusal(404, "NOT_FOUND", "Không tìm thấy cuộc trò chuyện.")
        if len(conv.get("messages", [])) >= MAX_MESSAGES:
            return refuse("AI_CONVERSATION_FULL")
    token: str | None = None
    if mode != "eval":
        got = await quota.acquire(db, uid, now, s)
        if isinstance(got, quota.Fail):
            return refuse(got.code, got.retry_after)
        token = got.token
    return Turn(
        db=db,
        actor=actor,
        uid=uid,
        llm=llm,
        repo=repo,
        now=now,
        question=question,
        masked=masked,
        client_id=body.clientId,
        conv_id=str(conv["_id"]) if conv else None,
        title=conv.get("title", "") if conv else question[:TITLE_CHARS],
        history=_history(conv, now) if conv else [],
        token=token,
        mode=mode,
    )


async def _semester_label(db: AsyncDatabase[Doc]) -> str | None:
    sem = await db["semesters"].find_one({"isCurrent": True}, {"name": 1})
    return sem.get("name") if sem else None


async def stream_turn(t: Turn) -> AsyncIterator[dict[str, Any]]:
    s = settings
    text = ""
    cards: list[dict[str, Any]] = []
    sources: list[dict[str, str]] = []
    facts: set[str] = set()
    tools_used: list[str] = []
    status, error_code = "error", "AI_ERROR"
    saved = started = False
    calls_made = 0
    first_request = True
    tokens = 0
    finish_reason = ""
    model = t.llm.model
    t0 = time.perf_counter()
    ttft_ms: int | None = None
    open_gen: AsyncIterator[LlmEvent] | None = None
    deadline = anyio.current_time() + _deadline_s()

    def remaining() -> float:
        return max(0.0, deadline - anyio.current_time())

    async def charge() -> None:
        nonlocal first_request, calls_made
        fail = await quota.charge_model_call(t.db, _clock(), s)
        if fail is not None:
            if first_request and t.mode != "eval":
                await quota.refund_user_day(t.db, t.uid, t.now)  # câu này chưa tốn gì ở Google → hoàn lượt SV
            raise _Denied(fail)
        first_request = False
        calls_made += 1

    try:
        if t.conv_id is None:
            t.conv_id = await t.repo.create(t.uid, t.title, t.now, s.ai_retention_days)
        user_msg = {
            "id": new_message_id(),
            "role": "user",
            "text": t.question,
            "clientId": t.client_id,
            "masked": t.masked,
            "at": t.now,
        }
        placeholder = {"id": t.message_id, "role": "assistant", "status": "streaming", "text": "", "startedAt": t.now}
        await t.repo.start_turn(t.uid, t.conv_id, user_msg, placeholder, t.now, s.ai_retention_days)
        started = True
        yield {
            "t": "start",
            "conversationId": t.conv_id,
            "messageId": t.message_id,
            "title": t.title,
            "masked": t.masked,
        }

        system = build_system_prompt(format_datetime_vn(t.now), await _semester_label(t.db))
        rounds: list[ToolRound] = []
        wrote = False
        for i in range(s.ai_max_model_calls):
            last = i == s.ai_max_model_calls - 1
            req = LlmRequest(
                system=system,
                history=t.history,
                question=t.question,
                tools=TOOL_DECLARATIONS,
                rounds=list(rounds),
                tool_choice="none" if last else "auto",
                max_output_tokens=s.ai_max_output_tokens,
                allow_fallback=t.mode != "eval",
            )
            calls: list[ToolCall] = []
            finish: Finish | None = None
            open_gen = gen = t.llm.stream(req, charge)
            while True:
                try:
                    with anyio.fail_after(remaining()):
                        ev = await anext(gen)
                except StopAsyncIteration:
                    break
                if isinstance(ev, TextDelta):
                    if not wrote:
                        wrote = True
                        ttft_ms = int((time.perf_counter() - t0) * 1000)
                        yield {"t": "status", "phase": "writing"}
                    text += ev.text
                    yield {"t": "delta", "text": ev.text}
                elif isinstance(ev, ToolCall):
                    calls.append(ev)
                else:
                    finish = ev
            open_gen = None
            if finish is not None:
                model, finish_reason = finish.model, finish.reason
                tokens += int(finish.usage.get("total_tokens") or 0)
            if not calls or last:
                break
            results: list[ToolResult] = []
            for c in calls:
                # Tên công cụ do MODEL đặt → chỉ chuyển tiếp / ghi log tên đã biết (review L4)
                known = c.name in KNOWN_TOOLS
                yield {"t": "status", "phase": "tool", **({"tool": c.name} if known else {})}
                with anyio.fail_after(remaining()):
                    out = await run_tool(c.name, c.args, ToolContext(t.db, t.actor, t.now))
                tools_used.append(c.name if known else "?")
                if t.trace is not None:
                    t.trace.setdefault("tools", []).append((c.name, dict(c.args)))
                if out.card is not None and out.card not in cards:
                    cards.append(out.card)
                sources.extend(x for x in out.sources if x not in sources)
                facts |= out.facts
                results.append(ToolResult(c.id, c.name, out.data))
            rounds.append(ToolRound(steps=finish.steps if finish else [], results=results))

        final = sanitize_answer(text) or EMPTY_ANSWER
        grounded = is_grounded_codes(final, facts, t.question)
        fields = {"status": "done", "text": final, "cards": cards, "sources": sources, "grounded": grounded}
        await t.repo.finish_message(t.uid, t.conv_id, t.message_id, {**fields, "at": t.now})
        saved, status, text = True, "done", final
        yield {"t": "done", "messageId": t.message_id, **{k: v for k, v in fields.items() if k != "status"}}
    except (anyio.get_cancelled_exc_class(), GeneratorExit):
        status = "stopped"
        raise
    except _Denied as d:
        error_code = d.fail.code
        yield error_event(error_code)
    except LlmError as e:
        error_code = _KIND_TO_CODE[e.kind]
        if e.kind == "quota_exhausted":
            await quota.mark_exhausted(t.db, t.now)
        yield error_event(error_code)
    except TimeoutError:
        error_code = "AI_TIMEOUT"
        yield error_event(error_code)
    except Exception as e:  # mọi lỗi khác: log TÊN lớp lỗi, không nội dung
        logger.warning("assistant lỗi không lường trước: %s", type(e).__name__)
        error_code = "AI_ERROR"
        yield error_event(error_code)
    finally:
        # Chạy kể cả khi bị hủy LẶP LẠI (ngắt kết nối) — xem docstring đầu tệp. Mỗi bước có hạn + bắt lỗi RIÊNG
        # (review L1): lưu lỗi (Atlas chập chờn) không được làm mất bước nhả khóa.
        with anyio.CancelScope(shield=True):
            if open_gen is not None:
                aclose = getattr(open_gen, "aclose", None)
                with anyio.move_on_after(5):
                    try:
                        if aclose is not None:
                            await aclose()
                    except Exception as e:
                        logger.warning("assistant đóng luồng model lỗi: %s", type(e).__name__)
            if started and not saved and t.conv_id is not None:
                partial: dict[str, Any] = {"status": status, "text": sanitize_answer(text), "cards": cards}
                partial["sources"] = sources
                if status == "error":
                    partial["errorCode"] = error_code
                with anyio.move_on_after(5):
                    try:
                        await t.repo.finish_message(t.uid, t.conv_id, t.message_id, {**partial, "at": t.now})
                    except Exception as e:
                        logger.warning("assistant lưu phần dở lỗi: %s", type(e).__name__)
            if t.token is not None:
                with anyio.move_on_after(5):
                    try:
                        await quota.release(t.db, t.uid, t.token)
                    except Exception as e:  # khóa vẫn tự hết hạn sau ai_lock_ttl_s
                        logger.warning("assistant nhả khóa lỗi: %s", type(e).__name__)
        total_ms = int((time.perf_counter() - t0) * 1000)
        if t.trace is not None:
            t.trace.update(
                {
                    "text": text,
                    "status": status,
                    "errorCode": None if status in ("done", "stopped") else error_code,
                    "model": model,
                    "calls": calls_made,
                    "ttftMs": ttft_ms,
                    "totalMs": total_ms,
                    "tokens": tokens,
                }
            )
        logger.info(
            "assistant turn turn=%s model=%s prompt=%s tools=%s calls=%d ttft_ms=%s total_ms=%d tokens=%d "
            "finish=%s status=%s code=%s",
            secrets.token_hex(4),  # mã ngẫu nhiên mỗi lượt — không nối được về SV qua DB (review L7)
            model,
            PROMPT_VERSION,
            ",".join(tools_used) or "-",
            calls_made,
            ttft_ms,
            total_ms,
            tokens,
            finish_reason or "-",
            status,
            None if status in ("done", "stopped") else error_code,
        )
