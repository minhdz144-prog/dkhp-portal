# Rà nhanh khu sau đăng nhập (Gđ 16, T16.06 — 01/12/2026)

GVHD góp ý "rà soát bố cục **từng** trang". Khu sau đăng nhập vừa làm giao diện v4 (Gđ 15, 30/11) → KHÔNG làm lại; chỉ chụp
**VIEWPORT** (thấy được nút nổi, thanh dính, mép gấp — ảnh toàn trang của E2E giấu các lỗi này), chấm theo 1 bảng tiêu chí,
sửa lỗi nặng nhất trong 1 ngày.

- Ảnh: `<vai trò>-<trang>-<khổ>.jpg` (`may` = 1440×900, `dt` = 390×844), `…-day.jpg` = đã cuộn tới đáy, `…-sau.jpg` = sau khi sửa.
  JPEG chất lượng 82 (87 ảnh ≈ 6 MB). Dữ liệu: seed demo (SV `2451010001` chưa đăng ký lớp nào, GV `gv001`, PĐT `phongdaotao`).
- Tiêu chí: **(a)** phần tử nổi/dính che nút hay nội dung · **(b)** thông tin lặp trên cùng màn · **(c)** hình/thanh không nhãn ·
  **(d)** khối trống không hướng dẫn · **(e)** > 1 nút chính · **(f)** bảng/danh sách dài không nhóm/không lọc · **(g)** chữ tràn /
  xuống dòng xấu ở 390px. Thứ tự sửa: (a) → (b) → (c) → (d); (f) và việc cần đổi luồng/dữ liệu → ghi giới hạn.

## Kết quả chấm

| Trang | 1440 | 390 | Ghi chú |
|---|---|---|---|
| SV Tổng quan | **(b)** "Học phí" 2 lần · **(d)** "Hôm nay" gần trống | (b) (d) | **Đã sửa** A3 + A4 |
| SV Đăng ký học phần | **(a)** nút nổi Trợ lý AI đè nút chính "Đăng ký" (cả khi thanh dính đáy lẫn khi cuộn hết) | đạt (nút nổi vốn ẩn) | **Đã sửa** A1 |
| SV Nguyện vọng · TKB · Học phí · Thông báo | đạt (trạng thái rỗng có hướng dẫn + nút dẫn) | đạt | — |
| SV Kết quả · CTĐT · Trợ lý AI | đạt | đạt | nút nổi chỉ đè nội dung LÚC ĐANG CUỘN (bình thường với nút nổi); cuộn tới đáy không che phần tử cuối (E2E A2) |
| SV Tài khoản | đạt | (a) nhẹ: nút nổi đè mép phải ô "Mật khẩu hiện tại" khi đang cuộn | cuộn tiếp thì hết; không sửa |
| GV Tổng quan | (d) nhẹ: dưới thẻ "Hôm nay" còn trống | đạt | thêm câu "Học kỳ bắt đầu ngày …" (A4); thêm khối mới = ngoài phạm vi |
| GV Lớp học phần | **(c)** thanh thứ 2 ("đã có điểm") không nhãn | (c) | **Đã sửa** A5 |
| GV Chi tiết lớp · Lịch dạy · Tài khoản · Thông báo | đạt | đạt | — |
| PĐT Bảng điều khiển · Học kỳ · Đợt đăng ký/nguyện vọng · Nhật ký · Người dùng · Tin tức · Học phí | đạt | (g) bảng hẹp bẻ chữ | PĐT làm việc trên máy tính; bảng trên điện thoại = giới hạn |
| PĐT Lớp học phần | (A6) 4 nút biểu tượng/hàng — dày nhưng đúng mẫu quản trị | (g) | ghi nhận, không sửa |
| PĐT Khoa – ngành | (f) 57 ngành 1 danh sách dài (4.283px) — có ô tìm | (g) | giới hạn / hướng phát triển |
| PĐT CTĐT · Học phần | đạt | (g) cột "Ngành" bẻ từng chữ | giới hạn |

## Đã sửa (E2E đỏ trước → xanh)

| # | Lỗi | Sửa | Kiểm |
|---|---|---|---|
| A1 | Nút nổi "Hỏi Trợ lý AI" đè nút chính "Đăng ký" của thanh Tổng tín chỉ (1024–1440px). Thử nâng nút nổi lên → lại đè thanh khi cuộn hết trang (thanh hết dính, nằm cao hơn) | Thanh tín chỉ CHỪA 5rem bên phải từ `md` (`md:pr-20`) → nút "Đăng ký" không bao giờ nằm trong cột của nút nổi, đúng ở MỌI vị trí cuộn | `assistant-fab.spec` A1 (1440 + 1024, 3 vị trí cuộn, giao hộp bao = 0) |
| A2 | (kiểm chung) cuộn tới đáy, phần tử bấm được cuối cùng của `main` bị nút nổi che? | — (chỉ trang Đăng ký vi phạm = A1) | `assistant-fab.spec` A2 (7 trang × 1440 + 412) |
| A3 | Tổng quan SV: "Học phí" ở ô số liệu dải chào + thẻ "Học phí" | Thẻ thứ 4 thành **"Thông báo mới"** (3 thông báo cá nhân mới nhất, API đọc sẵn có); ô dải chào còn nợ thì kèm hạn nộp | `ui-v3.spec` (sửa CÓ CHỦ ĐÍCH: heading "Học phí" = 0, "Thông báo mới" có) |
| A4 | Thẻ "Hôm nay" chỉ 1 câu khi không có buổi | `todayEmptyHint`: chưa có lớp → "Bạn chưa có lớp nào trong …" + liên kết "Đăng ký học phần →"; học kỳ chưa bắt đầu → ngày bắt đầu (giờ VN) | vitest `next-session.test` +3 ca |
| A5 | Thẻ lớp GV: thanh thứ 2 không nhãn | Nhãn "Đã có điểm g/n" ngay trên thanh + `role="progressbar"` có tên/giá trị; thẻ vẫn 1 liên kết | `lecturer.spec` A5 |

Ảnh trước/sau: `sv-dang-ky-may(-sau)`, `sv-tong-quan-may(-sau)`, `sv-tong-quan-dt(-sau)`, `gv-lop-hoc-phan-may(-sau)`,
`gv-lop-hoc-phan-dt(-sau)`, `gv-tong-quan-may(-sau)`.

**Video cần quay lại (T16.07):** `dang-ky-hoc-phan-may`, `xep-tkb-tu-dong-may`, `hang-cho-may` (thanh tín chỉ đổi đệm phải),
`nhap-diem-may` (thẻ lớp GV), `dang-nhap-may`, `dang-nhap-dt` (trang chủ — T16.02 — + Tổng quan SV).
