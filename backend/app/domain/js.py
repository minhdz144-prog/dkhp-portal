"""Mô phỏng ngữ nghĩa JavaScript ở những chỗ Python KHÁC JS — để bản Python cho kết quả y hệt bản TS.

Những khác biệt đã gặp (bộ đối chiếu parity bắt được):
- `round()` của Python làm tròn kiểu ngân hàng (2.5 → 2); `Math.round` của JS làm tròn nửa lên (2.5 → 3).
- `str(5.0)` = "5.0" nhưng `String(5)` = "5"; số mũ: Python "1e-05", JS "0.00001".
- `\\s` của JS khác `\\s` của Python (JS có U+FEFF; Python có \\x1c–\\x1f, \\x85); `\\w`, `\\b` của JS chỉ là ASCII.
- `$` của Python khớp cả trước "\\n" cuối chuỗi → dùng `\\Z`.
"""

import math
import re

EPSILON = 2.220446049250313e-16  # Number.EPSILON

# Tập ký tự khoảng trắng của JS (WhiteSpace + LineTerminator — ECMAScript §12.2, §12.3)
JS_WHITESPACE = "\t\n\v\f\r                  　﻿"
# Dùng trong lớp ký tự regex: `[{WS}]` ≙ `\s` của JS; `[^{WS}]` ≙ `\S`
WS = "\\t\\n\\v\\f\\r \\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff"


def js_round(x: float) -> float:
    """`Math.round`: làm tròn tới số nguyên gần nhất, nửa → lên (+∞)."""
    if not math.isfinite(x):
        return x
    f = math.floor(x)
    return float(f + 1 if x - f >= 0.5 else f)


def js_trim(s: str) -> str:
    """`String.prototype.trim`."""
    return s.strip(JS_WHITESPACE)


def js_str(x: float | int) -> str:
    """`String(number)` — Number::toString của ECMAScript (§6.1.6.1.20)."""
    if isinstance(x, bool):
        return "true" if x else "false"
    if isinstance(x, int):
        return str(x)
    if math.isnan(x):
        return "NaN"
    if math.isinf(x):
        return "Infinity" if x > 0 else "-Infinity"
    if x == 0.0:
        return "0"  # gồm cả -0
    sign = "-" if x < 0 else ""
    # repr() cho dãy chữ số NGẮN NHẤT khôi phục đúng số (giống JS) — chỉ khác cách trình bày
    text = repr(abs(x))
    mantissa, _, exp_text = text.partition("e")
    exp = int(exp_text) if exp_text else 0
    int_part, _, frac_part = mantissa.partition(".")
    if frac_part == "0":
        frac_part = ""
    raw = int_part + frac_part
    stripped = raw.lstrip("0")
    leading_zeros = len(raw) - len(stripped)
    digits = stripped.rstrip("0") or "0"
    # giá trị = 0.d1d2…dk × 10^n
    n = len(int_part) - leading_zeros + exp
    k = len(digits)
    if k <= n <= 21:
        out = digits + "0" * (n - k)
    elif 0 < n <= 21:
        out = digits[:n] + "." + digits[n:]
    elif -6 < n <= 0:
        out = "0." + "0" * (-n) + digits
    else:
        e = n - 1
        exp_out = f"e{'+' if e >= 0 else '-'}{abs(e)}"
        out = (digits if k == 1 else digits[0] + "." + digits[1:]) + exp_out
    return sign + out


_REGEX_SPECIAL = re.compile(r"[.*+?^${}()|[\]\\]")


def js_escape_regex(value: str) -> str:
    """Escape chuỗi tìm kiếm ĐÚNG như `escapeRegex` của bản TS (`/[.*+?^${}()|[\\]\\\\]/g`) — cho `$regex` của Mongo.

    Không dùng `re.escape` (escape thêm khoảng trắng, `-`, `#`…: vẫn đúng nghĩa với PCRE nhưng khác chuỗi gửi đi).
    """
    return _REGEX_SPECIAL.sub(lambda m: "\\" + m.group(0), value)


def js_number(s: str) -> float:
    """`Number(string)` cho chuỗi số thập phân thường gặp (chuỗi rỗng → 0, không phải số → NaN)."""
    t = js_trim(s)
    if t == "":
        return 0.0
    try:
        return float(t)
    except ValueError:
        return math.nan


def js_slice(s: str, end: int) -> str:
    """`s.slice(0, end)` của JS — đếm theo đơn vị UTF-16 (emoji = 2); cắt giữa cặp surrogate → bỏ nửa lẻ."""
    return s.encode("utf-16-le")[: 2 * end].decode("utf-16-le", errors="ignore")
