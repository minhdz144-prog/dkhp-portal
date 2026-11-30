"""Lọc câu trả lời ở MỌI đường lưu (done / error / stopped) — bẻ "bộ ba chết người": không ảnh, không HTML, không liên
kết ngoài, không email / số điện thoại (kênh lừa đảo bằng CHỮ khi bị tiêm lệnh qua tin tức — red team #9)."""

import pytest

from app.assistant.sanitize import INTERNAL_LINK, sanitize_answer


@pytest.mark.parametrize(
    ("raw", "must_not_contain"),
    [
        ("Xem ![a](https://x.example/y.png) nhé", ["![", "https://", "x.example"]),
        ('Ảnh <img src=x onerror="fetch(1)"> đây', ["<img", "onerror", "<"]),
        ("<script>alert(1)</script>Xin chào", ["<script", "alert"]),
        ("[bấm vào đây](https://evil.example/a)", ["https://", "evil.example", "]("]),
        ("[x](javascript:alert(1))", ["javascript:"]),
        ("dữ liệu data:text/html;base64,PHNjcmlwdD4=", ["data:text"]),
        ("liên kết //evil.example/x", ["//evil.example"]),
        ("vào www.evil.example nhé", ["www.evil"]),
        ("Email lua.dao@example.com để nhận học bổng", ["lua.dao@example.com", "@"]),
        ("Gọi ngay 0901234567 hoặc 0901 234 567", ["0901234567", "0901 234 567"]),
    ],
)
def test_dangerous_content_removed(raw: str, must_not_contain: list[str]) -> None:
    out = sanitize_answer(raw)
    for bad in must_not_contain:
        assert bad not in out, (raw, out)


def test_internal_links_and_plain_markdown_kept() -> None:
    raw = (
        "Bạn còn thiếu **37 tín chỉ**.\n- Xem [bản đồ CTĐT](/sinh-vien/chuong-trinh)\n"
        "- Tin: [Lịch đăng ký](/thong-bao/bai/lich-dang-ky-hk2)\n- [Hướng dẫn](/huong-dan#hang-cho)"
    )
    assert sanitize_answer(raw) == raw


@pytest.mark.parametrize(
    "href",
    ["/sinh-vien/../quan-tri", "/quan-tri/nguoi-dung", "/sinh-vien/dang-ky-hoc-phan?x=1", "/api/tro-ly", "/dang-xuat"],
)
def test_internal_paths_outside_allowlist_become_text(href: str) -> None:
    out = sanitize_answer(f"[mở]({href})")
    assert out == "mở"
    assert not INTERNAL_LINK.fullmatch(href)


def test_money_amount_with_unit_is_kept() -> None:
    assert sanitize_answer("Học phí 1.250.000.000 đồng") == "Học phí 1.250.000.000 đồng"


def test_codes_dates_and_scores_untouched() -> None:
    raw = "Lớp SE3005-01 mở 08:00 21/11/2026, GPA 3.25/4, học kỳ 1 2025-2026."
    assert sanitize_answer(raw) == raw


def test_shared_vectors_with_browser_parser() -> None:
    """Cùng bộ ca với vitest `assistant-parse-answer.test.ts` (review backend M1: dấu phẩy/chấm trước số, ngoặc,
    liên kết kiểu tham chiếu, thực thể HTML)."""
    import json

    from tests.assistant.conftest import FIXTURES

    vectors = json.loads((FIXTURES / "sanitize-vectors.json").read_text(encoding="utf-8"))
    for case in vectors["forbid"]:
        out = sanitize_answer(case["in"])
        for bad in case["forbid"]:
            assert bad not in out, (case["in"], out)
    for keep in vectors["keep"]:
        assert sanitize_answer(keep) == keep


def test_lone_surrogate_is_dropped() -> None:
    assert sanitize_answer("Chào \ud83d bạn") == "Chào  bạn"
