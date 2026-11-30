"""Tri thức hướng dẫn (sinh từ `src/lib/guide/*` bằng `npm run assistant:knowledge`); vitest so bản sinh với tệp."""

import json

from app.assistant import knowledge


def test_knowledge_file_is_student_only() -> None:
    data = json.loads(knowledge.KNOWLEDGE_PATH.read_text(encoding="utf-8"))
    assert data["items"], "knowledge.json rỗng"
    ids = {i["id"] for i in data["items"]}
    assert "dang-ky-hoc-phan" in ids and "hoi-hang-cho" in ids
    assert "nhap-diem" not in ids  # chức năng giảng viên / PĐT không đưa vào
    assert all(i["href"].startswith("/huong-dan#") for i in data["items"])


def test_search_by_keywords_vietnamese_with_and_without_diacritics() -> None:
    assert knowledge.search("danh sách chờ")[0]["id"] in {"hang-cho", "hoi-hang-cho"}
    assert knowledge.search("xep thoi khoa bieu tu dong")[0]["id"] == "xep-tkb-tu-dong"
    assert len(knowledge.search("đăng ký", k=3)) <= 3
    assert knowledge.search("thời tiết Hà Nội hôm nay") == []
