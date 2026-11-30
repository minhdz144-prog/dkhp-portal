"""Sắp xếp chuỗi tiếng Việt GIỐNG `localeCompare(…, "vi")` của JS (ICU, bảng CLDR "vi") — không cần PyICU.

Bản TS sắp danh sách lớp theo tên bằng ICU; Python thuần không có ICU → tự dựng khóa 3 mức như thuật toán UCA:
  1. CHỮ (mức chính): ă, â, đ, ê, ô, ơ, ư là chữ RIÊNG — a < ă < â < b … d < đ … o < ô < ơ … u < ư.
  2. DẤU THANH (mức phụ), so từ trái sang phải: không dấu < huyền < hỏi < ngã < sắc < nặng ("Hoà" < "Hòa").
  3. HOA/THƯỜNG (mức ba): chữ thường trước chữ hoa ("an" < "An" < "AN").
Chỉ xét mức sau khi các mức trước bằng nhau trên TOÀN chuỗi. Kiểm chứng bằng bộ đối chiếu
`tests/fixtures/parity/vi_sort.json` (danh sách tên ngẫu nhiên do chính ICU của Node sắp).
"""

import unicodedata

_LETTERS = "aăâbcdđeêfghijklmnoôơpqrstuưvwxyz"
_RANK = {ch: i for i, ch in enumerate(_LETTERS)}
# CLDR vi: &̀<<̉<<̃<<́<<̣
_TONES = {"̀": 1, "̉": 2, "̃": 3, "́": 4, "̣": 5}
_BREVE, _CIRCUMFLEX, _HORN = "̆", "̂", "̛"
_WITH_MARK = {
    (_BREVE, "a"): "ă",
    (_CIRCUMFLEX, "a"): "â",
    (_CIRCUMFLEX, "e"): "ê",
    (_CIRCUMFLEX, "o"): "ô",
    (_HORN, "o"): "ơ",
    (_HORN, "u"): "ư",
}

type ViKey = tuple[tuple[int, ...], tuple[int, ...], tuple[int, ...]]


def vi_key(text: str) -> ViKey:
    primary: list[int] = []
    secondary: list[int] = []
    tertiary: list[int] = []
    for ch in unicodedata.normalize("NFC", text):
        decomposed = unicodedata.normalize("NFD", ch)
        base, marks = decomposed[0], decomposed[1:]
        lower = base.lower()
        letter, tone = lower, 0
        for m in marks:
            if m in _TONES:
                tone = _TONES[m]
            else:
                letter = _WITH_MARK.get((m, letter), letter)
        if letter in _RANK:
            weight = 1000 + _RANK[letter]  # chữ cái sau số và dấu câu (như ICU)
        elif letter.isdecimal():  # isdigit() nhận cả "²" → int() lỗi
            weight = 500 + int(letter)
        else:
            weight = ord(letter) % 500  # khoảng trắng, dấu câu: trước chữ số
        primary.append(weight)
        secondary.append(tone)
        tertiary.append(1 if base != lower else 0)
    return (tuple(primary), tuple(secondary), tuple(tertiary))


def last_word(full_name: str) -> str:
    """Tên (chữ cuối) — như `n.trim().split(/\\s+/).pop()` của bản TS."""
    parts = full_name.split()
    return parts[-1] if parts else full_name


def roster_sort_key(full_name: str) -> tuple[ViKey, ViKey]:
    """Sắp theo TÊN (chữ cuối) rồi cả họ tên — cách sắp danh sách lớp quen thuộc ở Việt Nam."""
    return (vi_key(last_word(full_name)), vi_key(full_name))
