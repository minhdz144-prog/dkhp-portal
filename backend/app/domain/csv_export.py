"""Xuất CSV — bản Python của `src/lib/csv.ts`.

- RFC 4180: dấu phẩy, dòng CRLF; ô có `, " CR LF` hoặc khoảng trắng đầu/cuối được bọc "…", dấu " nhân đôi.
- BOM UTF-8 đầu tệp → Excel đọc đúng tiếng Việt.
- CHỐNG CSV/FORMULA INJECTION (OWASP): ô CHUỖI bắt đầu bằng = + - @ TAB CR → thêm ' phía trước. Ô SỐ giữ nguyên.
"""

import math
import re
from collections.abc import Sequence

from app.domain.js import WS, js_str

type CsvCell = str | int | float | None

_FORMULA_START = re.compile(r"^[=+\-@\t\r]")
_NEEDS_QUOTE = re.compile(rf'[",\r\n]|^[{WS}]|[{WS}]\Z')
_UNSAFE_FILE_CHARS = re.compile(r"[^\w.-]+", re.ASCII)  # \w của JS chỉ là ASCII


def neutralize_formula(value: str) -> str:
    return f"'{value}" if _FORMULA_START.search(value) else value


def csv_cell(value: CsvCell) -> str:
    if value is None:
        return ""
    if isinstance(value, int | float) and not isinstance(value, bool):
        text = js_str(value) if math.isfinite(value) else ""
    else:
        text = neutralize_formula(str(value))
    if _NEEDS_QUOTE.search(text):
        return '"' + text.replace('"', '""') + '"'
    return text


def to_csv(rows: Sequence[Sequence[CsvCell]]) -> str:
    """Bảng → nội dung tệp CSV (có BOM UTF-8)."""
    return "﻿" + "\r\n".join(",".join(csv_cell(c) for c in r) for r in rows) + "\r\n"


def safe_file_name(name: str) -> str:
    """Tên tệp an toàn cho header Content-Disposition."""
    return re.sub(r"-+", "-", _UNSAFE_FILE_CHARS.sub("-", name))
