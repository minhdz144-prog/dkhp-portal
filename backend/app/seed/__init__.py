"""SEED dữ liệu demo bằng Python (T6.06) — thay `scripts/seed.ts`. Chạy: `npm run seed` (= `python -m app.seed`).

Tài khoản demo khai báo cả ở `src/lib/demo-accounts.ts` (hằng số cho script kiểm thử; T7.07 bỏ khỏi trang đăng nhập)
→ `tests/test_seed.py` kiểm 2 nơi khớp nhau.
"""

DEMO_PASSWORD = "LoTrinh@2026"
DEMO_ACCOUNTS = (
    {"role": "student", "username": "2451010001", "label": "Sinh viên"},
    {"role": "lecturer", "username": "gv001", "label": "Giảng viên"},
    {"role": "admin", "username": "phongdaotao", "label": "Phòng Đào tạo"},
)
