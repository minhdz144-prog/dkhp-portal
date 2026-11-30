"""G7 — `ClassCancelInput` chạy BỘ CA DÙNG CHUNG với Zod (`backend/tests/fixtures/class-cancel-note-vectors.json`).

Ghi chú của PĐT đi thẳng vào thông báo của SV/GV → chặn ký tự điều khiển / định dạng ẩn (đảo chiều văn bản U+202E, nối
không độ rộng, ngăn dòng…) để không ai giả được câu của hệ thống; NFC để chuỗi trông giống nhau thì so giống nhau.
"""

import json
from pathlib import Path
from typing import Any

import pytest
from pydantic import ValidationError

from app.schemas.admin import ClassCancelInput

VECTORS = json.loads((Path(__file__).parents[1] / "fixtures" / "class-cancel-note-vectors.json").read_text("utf-8"))
CASES: list[dict[str, Any]] = VECTORS["cases"]


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_shared_vectors(case: dict[str, Any]) -> None:
    body = {**VECTORS["base"], **case["input"]}
    if not case["ok"]:
        with pytest.raises(ValidationError):
            ClassCancelInput.model_validate(body)
        return
    parsed = ClassCancelInput.model_validate(body).model_dump()
    for key, value in (case.get("out") or {}).items():
        assert parsed[key] == value, (key, parsed[key], value)


def test_vectors_cover_the_red_team_list() -> None:
    names = " ".join(c["name"] for c in CASES)
    for needle in ("U+202E", "U+200D", "U+2028", "NFC", "201 ký tự", "lý do lạ", "xuống dòng"):
        assert needle in names, needle
