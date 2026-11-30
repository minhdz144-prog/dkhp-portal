"""PHÂN BỔ THEO NGUYỆN VỌNG (Gđ 12) — lõi THUẦN: không DB, không mạng, không đồng hồ, không biến môi trường.

- `lottery`          bốc thăm kiểm chứng được theo RFC 3797
                     (mã cam kết → biên nhận → dấu vân tay danh sách → khóa → mã lượt)
- `timetable_score`  chấm TKB theo sở thích (port 1:1 `scoreTimetable` của T5.04)
- `bundle`           gói lớp tốt nhất cho 1 SV tại lượt của mình
                     (tham lam theo thứ tự ưu tiên + nhánh-và-cận, chính xác)
- `mechanism`        phân bổ tuần tự theo lượt (độc tài tuần tự ngẫu nhiên có nhóm ưu tiên)
                     + mã kết quả + chạy thử Monte Carlo

Thiết kế + tính chất + điều kiện: `plans/261124-2317-dang-ky-nguyen-vong/research/claude-02-thiet-ke-co-che.md`.
Chứng minh: `backend/tests/allocation` (T1–T8, oracle vét cạn). Không tệp nào ở đây được import pymongo/httpx/os/time
(`tests/allocation/test_purity.py`).
"""
