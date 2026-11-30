"""Cờ "mã chưa đối chiếu được": mã lớp/HP trong câu trả lời phải có trong kết quả công cụ hoặc câu hỏi (red team #12 —
SỐ không gắn cờ trên giao diện vì câu đúng có phép trừ; số chỉ là chỉ số đánh giá P6)."""

from app.assistant.grounding import extract_codes, is_grounded_codes


def test_extract_codes() -> None:
    assert extract_codes("Lớp SE3005-01 và học phần IT3201, không phải se3005") == {"SE3005-01", "IT3201"}


def test_unknown_code_is_flagged() -> None:
    assert is_grounded_codes("Bạn nên đăng ký SE9999-01", {"SE3005-01"}, "Nên học lớp nào?") is False


def test_code_from_question_is_fine() -> None:
    assert is_grounded_codes("Lớp SE9999-01 không tồn tại", set(), "Vì sao không đăng ký được SE9999-01?") is True


def test_course_code_grounded_by_its_class() -> None:
    assert is_grounded_codes("Học phần SE3005 còn chỗ", {"SE3005-01"}, "còn chỗ không") is True


def test_numbers_do_not_matter_for_ui_flag() -> None:
    assert is_grounded_codes("Bạn còn thiếu 37 tín chỉ", set(), "còn thiếu bao nhiêu") is True
