"""Giao diện TRUNG LẬP giữa bộ điều phối và nhà cung cấp model (Gemini thật / AI giả cho kiểm thử).

Bộ điều phối chỉ biết các kiểu ở đây; định dạng riêng của Google nằm gọn trong `gemini.py` (adapter duy nhất) →
Google đổi schema (đã đổi 1 lần 05/2026) thì chỉ sửa 1 tệp. `ToolRound.steps` là dữ liệu MỜ của nhà cung cấp
(Gemini: step `thought` kèm chữ ký + `function_call`) — bộ điều phối giữ nguyên, gửi lại ở vòng sau của CÙNG câu hỏi.
"""

import re
from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any, Literal, Protocol

type Charge = Callable[[], Awaitable[None]]
"""Gọi TRƯỚC MỖI request tới model (kể cả thử lại) — trừ lượt gọi toàn hệ thống; ném lỗi = không gửi request."""

type LlmErrorKind = Literal[
    "rate_limited", "quota_exhausted", "safety", "bad_request", "auth", "unavailable", "timeout", "malformed"
]


@dataclass(frozen=True)
class ChatMessage:
    role: Literal["user", "model"]
    text: str


@dataclass(frozen=True)
class ToolResult:
    call_id: str
    name: str
    data: dict[str, Any]


@dataclass(frozen=True)
class ToolRound:
    steps: list[dict[str, Any]]  # mờ — của nhà cung cấp
    results: list[ToolResult]


@dataclass
class LlmRequest:
    system: str
    history: list[ChatMessage]  # lượt cũ, CHỈ chữ
    question: str
    tools: list[dict[str, Any]]  # {name, description, parameters}
    rounds: list[ToolRound] = field(default_factory=list)
    tool_choice: Literal["auto", "none"] = "auto"
    max_output_tokens: int = 800
    allow_fallback: bool = True  # chế độ đánh giá tắt → số liệu không lẫn 2 model


@dataclass(frozen=True)
class TextDelta:
    text: str


@dataclass(frozen=True)
class ToolCall:
    id: str
    name: str
    args: dict[str, Any]


@dataclass(frozen=True)
class Finish:
    reason: str
    usage: dict[str, Any]
    steps: list[dict[str, Any]]
    model: str


type LlmEvent = TextDelta | ToolCall | Finish


class LlmError(Exception):
    """Lỗi đã phân loại. Thông điệp CHỈ gồm loại + mã HTTP (không thân request/phản hồi — có thể chứa câu hỏi)."""

    def __init__(self, kind: LlmErrorKind, status: int | None = None) -> None:
        super().__init__(f"{kind} (HTTP {status})" if status else kind)
        self.kind: LlmErrorKind = kind
        self.status = status


class LlmProvider(Protocol):
    name: str
    model: str

    def stream(self, req: LlmRequest, charge: Charge | None = None) -> AsyncIterator[LlmEvent]: ...


# ---------------------------------------------------------------- AI GIẢ (kiểm thử, E2E, quay video)


@dataclass(frozen=True)
class Say:
    """Phát chữ theo từng mảnh, nghỉ `delay` giây giữa 2 mảnh (để E2E thấy chữ chảy dần / kịp bấm Dừng).

    Chữ có thể chứa `{khóa}` → thay bằng giá trị cùng tên trong KẾT QUẢ CÔNG CỤ đã có trong request (mức đầu).
    """

    chunks: tuple[str, ...]
    delay: float = 0.0


@dataclass(frozen=True)
class Call:
    name: str
    args: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class Raise:
    kind: LlmErrorKind
    after_text: str = ""  # phát chữ này rồi mới lỗi (lỗi giữa luồng)


type ScriptStep = tuple[Say | Call | Raise, ...]
"""1 bước = 1 request tới model: chuỗi hành động. Có `Call` → model dừng chờ kết quả công cụ."""

_PLACEHOLDER = re.compile(r"\{([\w.]+)\}")


def lookup_path(data: Any, path: str) -> Any:
    for part in path.split("."):
        if isinstance(data, dict):
            data = data.get(part)
        elif isinstance(data, list) and part.isdigit() and int(part) < len(data):
            data = data[int(part)]
        else:
            return None
    return data


def _fill(text: str, req: LlmRequest) -> str:
    """`{khóa}` / `{a.b.0.c}` → giá trị trong KẾT QUẢ CÔNG CỤ đã có trong request (kết quả mới nhất thắng)."""
    results = [r.data for rnd in req.rounds for r in rnd.results][::-1]

    def repl(m: re.Match[str]) -> str:
        for data in results:
            value = lookup_path(data, m.group(1))
            if isinstance(value, (str, int, float)) and not isinstance(value, bool):
                return str(value)
        return m.group(0)

    return _PLACEHOLDER.sub(repl, text)


class ScriptedProvider:
    """AI giả KHÔNG trạng thái: chọn bước theo NỘI DUNG request (nguyên văn câu hỏi + số vòng công cụ đã có).

    Không có "con trỏ" sống giữa các lượt → chạy lại bao nhiêu lần, song song bao nhiêu SV cũng cho cùng kết quả
    (red team #7). Câu không có kịch bản → `default`. Hết bước mà model vẫn được gọi → trả lời mặc định ngắn.
    `log` (chỉ bật trong pytest) ghi lại từng request để kiểm nội dung gửi model.
    """

    name = "fake"
    model = "fake-model"

    def __init__(
        self,
        scripts: dict[str, list[ScriptStep]],
        default: list[ScriptStep] | None = None,
        log: list[LlmRequest] | None = None,
    ) -> None:
        self.scripts = scripts
        self.default = default or [(Say(("Mình chỉ hỗ trợ việc học vụ của bạn trên Ntt.site.",)),)]
        self.log = log

    def _step(self, req: LlmRequest) -> ScriptStep:
        steps = self.scripts.get(req.question.strip(), self.default)
        i = len(req.rounds)
        if req.tool_choice == "none":
            # lượt cuối bị ép không gọi công cụ → bỏ mọi Call trong bước
            step = steps[i] if i < len(steps) else (Say(("Mình đã tra xong.",)),)
            return tuple(a for a in step if not isinstance(a, Call)) or (Say(("Mình đã tra xong.",)),)
        return steps[i] if i < len(steps) else (Say(("Mình đã tra xong.",)),)

    async def stream(self, req: LlmRequest, charge: Charge | None = None) -> AsyncIterator[LlmEvent]:
        import anyio

        if charge is not None:
            await charge()
        if self.log is not None:
            self.log.append(req)
        step = self._step(req)
        calls: list[dict[str, Any]] = []
        n = len(req.rounds)
        for action in step:
            if isinstance(action, Say):
                for j, chunk in enumerate(action.chunks):
                    if j and action.delay:
                        await anyio.sleep(action.delay)
                    yield TextDelta(_fill(chunk, req))
            elif isinstance(action, Call):
                call_id = f"fake-{n}-{len(calls)}"
                calls.append({"type": "function_call", "id": call_id, "name": action.name, "arguments": action.args})
                yield ToolCall(call_id, action.name, dict(action.args))
            else:
                if action.after_text:
                    yield TextDelta(action.after_text)
                raise LlmError(action.kind)
        yield Finish("requires_action" if calls else "completed", {"total_tokens": 0}, calls, self.model)
