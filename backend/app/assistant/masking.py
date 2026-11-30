"""Che dãy số dài trong CÂU HỎI trước khi gửi Google (Minh chọn: ≥ 9 chữ số → `[số]` + báo SV).

Bắt số điện thoại (`0901 234 567`, `0901.234.567`, `090-123-4567`, `(090) 123 4567`), CCCD, MSSV (10 chữ số). Nhóm
chữ số nối bằng 1 dấu cách / chấm / gạch (có thể trong ngoặc), MỖI NHÓM ≥ 2 chữ số → "học kỳ 1 2025-2026" (nhóm "1"
lẻ) KHÔNG bị che. `DIGIT_RUN` dùng chung với `sanitize.py` (lọc câu trả lời).
"""

import re

# Ngoặc CHỈ ở nhóm ĐẦU (mã vùng "(090) 123 4567") — ngoặc giữa chuỗi là chữ thường ("năm học 2021-2022 (02/08/2021)"
# từng bị che nhầm khi chạy bộ vàng — T10.06)
DIGIT_RUN = re.compile(r"(?<!\d)(?:\(\d{2,4}\)|\d{2,})(?:[ .\-]\d{2,})*(?!\d)")
MASK = "[số]"
MIN_DIGITS = 9


def _digits(s: str) -> int:
    return sum(ch.isdigit() for ch in s)


def mask_digits(text: str) -> tuple[str, bool]:
    masked = False

    def repl(m: re.Match[str]) -> str:
        nonlocal masked
        if _digits(m.group(0)) >= MIN_DIGITS:
            masked = True
            return MASK
        return m.group(0)

    out = DIGIT_RUN.sub(repl, text)
    return out, masked
