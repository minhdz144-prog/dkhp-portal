"""Định dạng tiền VNĐ — bản Python của `formatVnd` (`src/lib/tuition.ts`): "1.250.000 đ".

Dùng ở nội dung thông báo / nhật ký do máy chủ soạn (Gđ 14, P3) → phải ra ĐÚNG chuỗi trình duyệt hiển thị. Bộ ca dùng
chung `backend/tests/fixtures/money-format-vectors.json` (vitest + pytest cùng đọc).
"""


def format_vnd(amount: int) -> str:
    sign = "-" if amount < 0 else ""
    return f"{sign}{abs(amount):,}".replace(",", ".") + " đ"
