# ROADMAP — Ntt.site (4 tuần, bảo vệ ~09/12/2026)

> Claude đánh dấu `[x]` khi hoàn thành. Mỗi tuần kết thúc bằng một **điểm kiểm tra demo**.
> Cột **Báo cáo** cho biết hạng mục cung cấp nội dung cho chương nào.

| Tuần | Thời gian | Trọng tâm | Báo cáo |
|---|---|---|---|
| 1 | 09–15/11 | Khảo sát, design system, models, seed, đăng nhập, layout, CRUD quản trị | Ch.2 Khảo sát, Ch.3 Thiết kế |
| 2 | 16–22/11 | **Đăng ký học phần** (lõi), hủy, thời khóa biểu, unit test | Ch.4 — trọng tâm |
| 3 | 23–29/11 | Điểm/GPA/tiến độ, trang chủ + tin tức, test tải k6, deploy | Ch.4, Ch.5 |
| 4 | 30/11–09/12 | Đóng băng tính năng, sửa lỗi, UX, số liệu, slide, video | Ch.5, Kết luận |

---

## Tuần 1 (09–15/11) — Nền tảng
- [x] Hạ tầng: thư viện, scripts, kết nối DB, font, metadata noindex (T1.01)
- [x] Thu thập dữ liệu công khai của trường → `data/ntt/*.json` (T1.02)
- [x] Khảo sát hệ thống tham chiếu `docs/khao-sat-he-thong.md` + chốt sitemap (T1.03)
- [x] Design system: token màu, theme shadcn (T1.04)
- [x] Mongoose models + index (T1.05, T1.06)
- [x] Đăng nhập 3 vai trò, rate limit + khóa tạm, `proxy.ts`, `requireRole()` (T1.07, T1.08)
- [x] Seed dữ liệu (T1.09)
- [x] Layout công khai + trang đăng nhập + layout 3 khu vực (T1.10–T1.12)
- [x] Admin CRUD: học phần, học kỳ, lớp học phần, đợt đăng ký (T1.13–T1.16)
- **Điểm kiểm tra:** 3 tài khoản demo vào đúng khu vực; admin tạo được 1 lớp học phần + 1 đợt đăng ký qua giao diện.

## Tuần 2 (16–22/11) — Đăng ký học phần (lõi)
- [x] `server/rules/`: 6 luật dạng hàm thuần + unit test Vitest (hợp lệ, vi phạm, biên)
- [x] `enrollment.service`: chạy luật → transaction → tăng sĩ số nguyên tử → Enrollment → AuditLog; bắt E11000; idempotent
- [x] Hủy đăng ký trong thời hạn (giảm sĩ số nguyên tử + AuditLog)
- [x] Màn hình đăng ký: danh sách lớp mở, lọc, sĩ số, xem trước TKB, cảnh báo trước khi gửi, đếm ngược
- [x] Thời khóa biểu: lưới tuần (desktop) + danh sách theo ngày (mobile)
- [x] Test tranh chấp: 2 sinh viên tranh chỗ cuối → chỉ 1 thành công
- **Điểm kiểm tra:** demo đăng ký/hủy đầy đủ, test luật xanh.

## Tuần 3 (23–29/11) — Kết quả học tập, cổng thông tin, hiệu năng
- [x] Giảng viên: lớp được phân công, danh sách SV, nhập điểm, khóa điểm
- [x] Sinh viên: bảng điểm, GPA hệ 4/hệ 10, tiến độ CTĐT
- [x] Trang chủ, thông báo theo chuyên mục (tìm/lọc, badge "Mới"), CTĐT dạng cây, khoa/viện
- [x] Bảng điều khiển Phòng Đào tạo (thẻ số liệu, biểu đồ, bảng lọc/phân trang server)
- [x] Test tải k6: 200 SV đồng thời (giới hạn Atlas Free) → p95, tỷ lệ lỗi, không vượt sĩ số (T3.05, `docs/kiem-thu-tai.md`) — phát hiện hot document → T3.07 chờ Minh
- [x] Deploy Vercel + Atlas — ✅ 30/11: **https://nttsite.site** (frontend + backend trên Vercel `sin1`, Atlas `dkhp_prod`; VNPay sandbox + IPN thật đã thử) — `docs/trien-khai.md` mục 8
- **Điểm kiểm tra:** link demo công khai chạy được; có bảng số liệu k6.

## Tuần 4 (30/11–09/12) — Hoàn thiện & bảo vệ
- [ ] Đóng băng tính năng (từ 30/11 chỉ sửa lỗi)
- [ ] Sửa lỗi, đánh bóng UX, Lighthouse (Accessibility/Performance) — T4.10 rà UX điện thoại ✅; còn lỗi từ test tay + Lighthouse
- [x] 2–3 kịch bản Playwright cho luồng chính (đăng nhập → đăng ký → xem TKB)
- [x] Số liệu + hình ảnh cho báo cáo (ghi chú riêng của tác giả; còn Lighthouse)
- [ ] README (cài đặt, tài khoản demo) ✅ Phiên 7 · slide bảo vệ, video demo 5–7 phút (chưa — sau deploy)
- [x] **Bổ sung (Minh duyệt 10/11, Phiên 8):**
  - T3.07 giữ chỗ trước / transaction sau + đồng bộ sĩ số;
  - T4.04 giảm lệnh DB;
  - T4.05 lịch .ics + in TKB (16 tiết NTTU);
  - T4.06 CSV;
  - T4.07 thông báo cá nhân;
  - T4.08 kiểm thử bảo mật OWASP;
  - T4.09 sơ đồ báo cáo.
- [x] **Giai đoạn 10 — Trợ lý AI cho sinh viên** (Minh chọn 18/11, làm 21/11 — ✅ 21/11 đã gộp `master`): Google Gemini gói miễn phí qua `httpx` (0 thư viện mới), 7 công cụ CHỈ ĐỌC + "vì sao chưa đăng ký được" bằng chính bộ luật, trang + nút nổi mini-chat, lịch sử 180 ngày, 👍/👎, hạn mức theo lượt gọi model, bộ câu vàng với model thật (`docs/danh-gia-tro-ly.md`), `testkit set-passwords` cho bản deploy — `plans/261118-1328-tro-ly-ai/plan.md`, TASKS T10.01–T10.06.
- [x] **Giai đoạn 11 — Gói A (icon riêng + cài như ứng dụng, Điều khoản, tải dữ liệu của tôi) + vòng đời mật khẩu (mật khẩu ban đầu theo ngày sinh, bắt đổi lần đầu, quên mật khẩu bằng mã 1 lần)** (Minh chọn 22/11, làm 22/11 trên nhánh `quen-mat-khau` — ✅ 23/11 đã gộp `master`) — `plans/261122-1355-tai-du-lieu-quen-mat-khau/plan.md`, TASKS T11.01–T11.05.
- [x] **Giai đoạn 12 — Đăng ký theo nguyện vọng** (bốc thăm kiểm chứng được RFC 3797 + drand, gói lớp tốt nhất, giữ chỗ cùng transaction, ghi theo lô 1 người ghi, SV tự kiểm 6 bước, thực nghiệm 6 cơ chế; làm 25/11 trên nhánh `nguyen-vong` — ✅ 25/11 đã gộp `master`) — `plans/261124-2317-dang-ky-nguyen-vong/plan.md`, TASKS T12.01–T12.05.
- [x] **Giai đoạn 13 — Hủy lớp học phần + hủy hàng loạt lớp dưới sĩ số tối thiểu** (Minh chọn 27/11 sau buổi tư vấn; làm 27/11 trên nhánh `huy-lop` — ✅ 28/11 đã gộp `master`) — 2 lệnh (đổi trạng thái nguyên tử + dọn có khóa thuê), chỉ sau khi đợt đóng ≥ 5′ và trước ngày bắt đầu HK, thông báo SV kèm lớp thay thế — `plans/261127-1640-huy-lop-hoc-phan/plan.md`, TASKS T13.01–T13.03.
- [x] **Giai đoạn 14 — Học phí + thanh toán VNPay sandbox** (Minh giao 29/11, nhánh `hoc-phi` — ✅ 30/11 đã gộp `master`): học phí tạm tính (đơn giá 1 tín chỉ + hạn nộp) · công nợ chỉ đọc (phiếu báo SV, công nợ PĐT + CSV) · thanh toán VNPay sandbox (1 hàm xác nhận cho IPN/trả về/querydr, lệnh chờ không kẹt, hoàn tay, đối soát). Đã trả thẻ thử với VNPay sandbox THẬT ở máy (30/11); querydr của sandbox trả lỗi 99 phía VNPay.
  - [x] P1 học phí tạm tính (đơn giá + hạn nộp của học kỳ, "N TC × đơn giá" ở trang đăng ký).
  - [x] P2 công nợ CHỈ ĐỌC (phiếu báo SV in được, công nợ PĐT + CSV) — **điểm cắt 1: deploy được P1 + P2**.
  - [x] P3 thanh toán VNPay sandbox — cổng giả lập (E2E E9–E18, đột biến 15/15) + spike sandbox THẬT 30/11 đạt (chuỗi trả về + IPN thật trên https://nttsite.site).
- [x] **Giai đoạn 15 — Giao diện v4 "làm mới hẳn"** (Minh chọn hướng B 30/11 sau góp ý người dùng thật; nhánh `ui-v4` — ✅ 01/12 đã gộp `master` + lên https://nttsite.site) — `AreaHero` dải chào 3 vai trò, vùng tối `.inverse`, primitive v4, hiệu ứng CSS hữu hạn ≤ 5 s (WCAG 2.2.2), tương phản lớp chồng đo bằng `blend()`; đăng nhập 2 cột; phần dưới slide trang chủ CẮT theo kế hoạch — `plans/261130-1729-giao-dien-v4/plan.md`, TASKS T15.01–T15.06. Còn: Minh test tay + Lighthouse v4 (đo tay).
- [x] **Giai đoạn 16 — Cổng công khai có ảnh + bố cục lại** (góp ý GVHD 01/12; nhánh `bo-cuc-anh`) — ảnh trường có ghi nguồn (danh mục `PUBLIC_IMAGES`, tái tạo được), `PageHero`, trang chủ 4 khối, Thông báo đồng đều, CTĐT 8 khối ngành (6.206 → 3.774px), Khoa/Viện + Giới thiệu có ảnh; rà nhanh khu sau đăng nhập (4 lỗi bố cục) — `plans/261201-1406-cong-khai-co-anh/plan.md`, TASKS T16.01–T16.07. ✅ 01/12 đã gộp `master` + lên https://nttsite.site. Còn: nhắn thầy xem lại, Lighthouse.
- **Điểm kiểm tra:** tổng duyệt bảo vệ với link demo ổn định.

---

## Hướng phát triển (ghi vào mục "Hướng phát triển" của báo cáo)
- Husky + lint-staged, CI với GitHub Actions (lint, typecheck, test)
- Nhập sinh viên/giảng viên hàng loạt từ Excel/CSV
- Danh sách chờ khi lớp đầy, tự động đôn khi có người hủy
- Thông báo trong hệ thống / email / Zalo
- Bộ kiểm thử Playwright đầy đủ
- Hàng đợi đăng ký (Redis/BullMQ), cập nhật sĩ số thời gian thực (SSE/WebSocket)
- Thanh toán học phí trực tuyến, ứng dụng di động
- Tích hợp SSO của trường; gợi ý lộ trình học bằng AI
