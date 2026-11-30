"""`format_vnd` (Python) ≡ `formatVnd` (TS) theo bộ ca dùng chung — thông báo phải khớp giao diện."""

import json
from pathlib import Path
from typing import Any

import pytest

from app.domain.money import format_vnd

VECTORS = json.loads((Path(__file__).parents[1] / "fixtures" / "money-format-vectors.json").read_text("utf-8"))
CASES: list[dict[str, Any]] = VECTORS["cases"]


@pytest.mark.parametrize("case", CASES, ids=[str(c["amount"]) for c in CASES])
def test_format_vnd_matches_shared_vectors(case: dict[str, Any]) -> None:
    assert format_vnd(case["amount"]) == case["text"]
