"""Che dãy ≥ 9 chữ số TRƯỚC khi gửi Google (số điện thoại, CCCD, MSSV…) — Minh chọn: thay `[số]` + báo SV."""

import pytest

from app.assistant.masking import mask_digits


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("SĐT của mình 0901 234 567 nhé", "SĐT của mình [số] nhé"),
        ("số 0901.234.567", "số [số]"),
        ("gọi 090-123-4567", "gọi [số]"),
        ("CCCD 079203001234", "CCCD [số]"),
        ("mã sinh viên 2451010001", "mã sinh viên [số]"),
    ],
)
def test_long_digit_runs_are_masked(text: str, expected: str) -> None:
    assert mask_digits(text) == (expected, True)


@pytest.mark.parametrize(
    "text",
    [
        "Học kỳ 1 2025-2026 có bao nhiêu tín chỉ?",  # năm học: 8 chữ số
        "Lớp SE3005-01 học thứ 2 tiết 1-3",
        "Hôm nay 21/11/2026 lúc 10:30",
        "Mình còn thiếu 37 tín chỉ, GPA 3.25",
        "12345678",  # đúng 8 chữ số
    ],
)
def test_short_numbers_are_kept(text: str) -> None:
    assert mask_digits(text) == (text, False)


def test_parenthesised_and_after_punctuation() -> None:
    assert mask_digits("Liên hệ (090) 123 4567") == ("Liên hệ [số]", True)
    assert mask_digits("Hotline,0901234567") == ("Hotline,[số]", True)
