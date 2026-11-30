"""Đối chiếu MÃ lớp/học phần trong câu trả lời với kết quả công cụ (cờ giao diện, không chặn).

Mã phải có trong `facts` (P2) hoặc trong câu hỏi; mã học phần (`SE3005`) được coi là có căn cứ nếu một mã lớp của nó
(`SE3005-01`) có trong dữ liệu. Số KHÔNG gắn cờ ở đây (câu đúng có phép trừ — red team #12); số là chỉ số đánh giá P6.
"""

import re

_CODE = re.compile(r"\b[A-Z]{2,4}\d{4}(?:-\d{2,3})?\b")


def extract_codes(text: str) -> set[str]:
    return set(_CODE.findall(text))


def is_grounded_codes(text: str, facts: set[str], question: str) -> bool:
    known = facts | extract_codes(question)
    for code in extract_codes(text):
        if code in known:
            continue
        if "-" not in code and any(k.startswith(code + "-") for k in known):
            continue
        return False
    return True
