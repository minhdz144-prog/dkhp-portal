"""Pydantic cho `/me/assistant/*` (lớp kiểm tra thứ 2 — Zod ở route handler/Server Action của Next là lớp 1) + hợp đồng
sự kiện NDJSON. Ngữ nghĩa chuỗi như JS (trim kiểu `String.prototype.trim`, độ dài đếm UTF-16) — giống
`schemas/admin.py`.
"""

import re
import unicodedata
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, field_validator

from app.core.config import settings
from app.domain.js import js_trim

MAX_CHARS = settings.ai_max_input_chars
_UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
_OBJECT_ID = re.compile(r"^[0-9a-f]{24}$")


def utf16_len(s: str) -> int:
    return len(s.encode("utf-16-le")) // 2


class AskBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: str
    clientId: str
    conversationId: str | None = None

    @field_validator("text")
    @classmethod
    def _text(cls, v: str) -> str:
        v = unicodedata.normalize("NFC", js_trim(v))
        if not 1 <= utf16_len(v) <= MAX_CHARS:
            raise ValueError("Câu hỏi 1–2.000 ký tự.")
        return v

    @field_validator("clientId")
    @classmethod
    def _client_id(cls, v: str) -> str:
        if not _UUID.fullmatch(v):
            raise ValueError("clientId không hợp lệ.")
        return v

    @field_validator("conversationId")
    @classmethod
    def _conversation_id(cls, v: str | None) -> str | None:
        if v is not None and not _OBJECT_ID.fullmatch(v):
            raise ValueError("conversationId không hợp lệ.")
        return v


class ConsentBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    version: str
    ageConfirmed: Literal[True]  # ô "Tôi từ 18 tuổi trở lên" bắt buộc (điều khoản Gemini API)


class RatingBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    value: Literal[1, -1, 0]
    reason: Literal["wrong_data", "off_topic", "unclear"] | None = None


# ---------------------------------------------------------------- hợp đồng sự kiện NDJSON (khóa `t`)

EVENT_KEYS: dict[str, dict[str, type | tuple[type, ...]]] = {
    "start": {"conversationId": str, "messageId": str, "title": str, "masked": bool},
    "status": {"phase": str},
    "delta": {"text": str},
    "done": {"messageId": str, "text": str, "cards": list, "sources": list, "grounded": bool},
    "error": {"code": str, "message": str, "retry": bool},
}
_OPTIONAL = {"status": {"tool": str}}


def validate_event(e: dict[str, Any]) -> None:
    """Ném AssertionError nếu sự kiện sai hợp đồng (dùng trong kiểm thử)."""
    kind = e.get("t")
    assert kind in EVENT_KEYS, f"sự kiện lạ: {kind}"
    required = EVENT_KEYS[kind]
    optional = _OPTIONAL.get(kind, {})
    assert set(e) - {"t"} <= set(required) | set(optional), f"{kind}: khóa thừa {set(e) - set(required) - {'t'}}"
    for key, typ in required.items():
        assert isinstance(e.get(key), typ), f"{kind}.{key}"
    for key, typ in optional.items():
        if key in e:
            assert isinstance(e[key], typ), f"{kind}.{key}"
    if kind == "status":
        assert e["phase"] in ("tool", "writing")
