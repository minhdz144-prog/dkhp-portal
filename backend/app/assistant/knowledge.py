"""Tri thức hướng dẫn cho `get_guide` — `knowledge.json` SINH từ `src/lib/guide/{content,faq}.ts`
(`npm run assistant:knowledge`, chỉ mục của sinh viên). Nằm trong `backend/` vì bản deploy backend có Root Directory
= `backend`.

Tìm theo từ khóa, bỏ dấu tiếng Việt (SV gõ không dấu vẫn thấy). Câu ≥ 2 từ phải khớp ít nhất 1 CẶP từ liền nhau → câu
ngoài lề ("thời tiết Hà Nội") không kéo ra mục hướng dẫn chỉ vì trùng 1 chữ.
"""

import itertools
import json
import re
import unicodedata
from functools import cache
from pathlib import Path
from typing import Any

KNOWLEDGE_PATH = Path(__file__).with_name("knowledge.json")

_STOP = frozenset(
    "la cua va co khong cho toi minh ban the nao gi sao nay hom thi duoc de o voi mot cac nhung khi bao nhieu lam can "
    "muon hay ve den trong ra vao a oi nhe a duoc roi".split()
)
_WORD = re.compile(r"[a-z0-9]+")


def fold(text: str) -> str:
    """Chữ thường, bỏ dấu (đ → d)."""
    decomposed = unicodedata.normalize("NFD", text.lower().replace("đ", "d"))
    return "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn")


def _tokens(text: str) -> list[str]:
    return [w for w in _WORD.findall(fold(text)) if w not in _STOP]


def _bigrams(words: list[str]) -> set[str]:
    return {f"{a} {b}" for a, b in itertools.pairwise(words)}


@cache
def items() -> list[dict[str, Any]]:
    return list(json.loads(KNOWLEDGE_PATH.read_text(encoding="utf-8"))["items"])


@cache
def _index() -> list[tuple[dict[str, Any], set[str], set[str], set[str]]]:
    out = []
    for it in items():
        body = " ".join([it["title"], it.get("summary", ""), it.get("answer", ""), *it.get("steps", [])])
        words = _WORD.findall(fold(body))
        title_words = _WORD.findall(fold(it["title"]))
        out.append((it, set(words), _bigrams(words), _bigrams(title_words)))
    return out


def search(query: str, k: int = 3) -> list[dict[str, Any]]:
    q = _tokens(query)
    if not q:
        return []
    q_bi = _bigrams(q)
    scored: list[tuple[int, int, dict[str, Any]]] = []
    for pos, (it, words, bigrams, title_bi) in enumerate(_index()):
        bi_hits = len(q_bi & bigrams)
        if len(q) >= 2 and bi_hits == 0:
            continue
        score = len(set(q) & words) + 2 * bi_hits + 3 * len(q_bi & title_bi)
        if score > 0:
            scored.append((score, -pos, it))
    scored.sort(key=lambda t: (t[0], t[1]), reverse=True)
    return [it for _, _, it in scored[:k]]
