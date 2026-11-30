"""Chọn nhà cung cấp model theo cấu hình: off → None · fake → AI giả (kịch bản E2E) · gemini → Google."""

from app.assistant.gemini import GeminiProvider
from app.assistant.llm import LlmProvider, ScriptedProvider
from app.core.config import Settings, effective_ai_provider

_gemini: GeminiProvider | None = None


def provider_for(s: Settings) -> LlmProvider | None:
    global _gemini
    match effective_ai_provider(s):
        case "off":
            return None
        case "fake":
            from app.assistant.fake_scripts import E2E_DEFAULT, E2E_SCRIPTS

            return ScriptedProvider(E2E_SCRIPTS, E2E_DEFAULT)
        case "gemini":
            if _gemini is None:
                _gemini = GeminiProvider(s)
            return _gemini
