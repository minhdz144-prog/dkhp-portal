# Kiểm thử & gia cố bảo mật (T4.08)

> 10/11/2026, Phiên 8. Đối chiếu **OWASP Top 10 (2021)** ↔ biện pháp trong Ntt.site ↔ **bằng chứng kiểm thử chạy được**.
> Lệnh: `npm run db:check-security` (cần dev server cổng 3100 + đã seed) — **18/18 đạt**. Chạy cuối vì bài rate limit chặn IP ~60 giây.

## 1. Bảng OWASP Top 10 (2021)

| # | Rủi ro | Biện pháp trong Ntt.site | Bằng chứng kiểm thử |
|---|---|---|---|
| A01 | **Broken Access Control** | Phân quyền 2 tầng: `proxy.ts` (lạc quan) + `auth-guard` đọc phiên thật từ DB ở **mọi** page (`requirePageUser` dòng đầu) và Server Action / route (`requireRole`). Phân quyền **theo đối tượng**: GV chỉ thao tác lớp có `lecturerId` của mình, lớp người khác → 404 như không tồn tại. Thông báo chỉ đọc/sửa của chính mình. | `db:check-guard` (lộ nội dung khi chỉ kiểm ở layout — đã sửa, có mutation test); `db:check-grades` mục A; `db:check-notifications` (IDOR); `db:check-security` mục 2 (chưa đăng nhập, sai vai trò, IDOR CSV + trang nhập điểm qua HTTP); E2E `export.spec` (IDOR qua HTTP) |
| A02 | Cryptographic Failures | Mật khẩu băm scrypt (Better Auth); cookie phiên ký HMAC, `httpOnly`; HSTS trên production; `.env.local` không commit. Mật khẩu tạm do PĐT cấp ngẫu nhiên, hiển thị 1 lần. | `db:check-auth`; `db:check-users` |
| A03 | **Injection** | Mongoose + Zod ở server cho mọi input (không ghép chuỗi truy vấn). **XSS:** tin thu thập được làm sạch theo allowlist; tin PĐT soạn là văn bản thường → escape (`plain-text-html.ts`). **CSV injection:** ô bắt đầu `= + - @` bị thêm `'`. **ICS:** escape theo RFC 5545. | Unit `crawl-parse` (XSS), `plain-text-html`, `csv`, `ics`; `db:check-security` mục 4 (tin chứa `<script>`, `onerror` → hiển thị `&lt;script&gt;`); `db:check-grades` mục E (tên `=HYPERLINK(…)`) |
| A04 | Insecure Design | Luật nghiệp vụ là hàm thuần có unit test; bất biến sĩ số `count(Enrollment) ≤ enrolledCount ≤ capacity`; khóa theo SV chống write skew; unique index phòng thủ lớp 2. | `db:check-enrollment` 34/34; k6 (`docs/kiem-thu-tai.md`) |
| A05 | **Security Misconfiguration** | Header: **CSP** (`default-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`), `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, HSTS (production), tắt `X-Powered-By`. Tệp tải về `Cache-Control: private, no-store`. Trang `noindex`. | `db:check-security` mục 1; E2E 56/56 + a11y không có vi phạm CSP trong console |
| A06 | Vulnerable Components | Dùng bản ổn định mới (Next 16.4, FastAPI, PyMongo Async); không cài thêm thư viện khi chưa cần; công cụ chỉ dùng lúc phát triển nằm ở `devDependencies`. | `npm audit --omit=dev` (16/11): **0 cảnh báo**. Trước đó (10/11) có 6 cảnh báo (2 thấp, 4 trung bình), tất cả nằm trong CLI `shadcn` (deepmerge, minimatch qua ts-morph). CLI này chỉ dùng lúc thêm component; CSS `shadcn/tailwind.css` biên dịch lúc build. → 16/11 chuyển `shadcn` sang `devDependencies` (Vercel vẫn cài khi build). `npm audit` đầy đủ còn 12 cảnh báo, đều ở công cụ phát triển (CLI `shadcn` + `typescript-eslint` của ESLint, qua `minimatch`), không có trong bản chạy. KHÔNG dùng `npm audit fix --force` (hạ `shadcn` xuống 1.0.0, phá vỡ). |
| A07 | **Identification & Authentication Failures** | Rate limit 10 lần/phút/IP cho đăng nhập (lưu DB → đúng cả khi nhiều instance); khóa tạm tài khoản 5 lần sai → 15 phút (ghi cả tên không tồn tại → không dò được tài khoản); không cho tự đăng ký; đổi mật khẩu thu hồi phiên thiết bị khác; phiên bị thu hồi mất hiệu lực **ngay** (đọc phiên từ DB, không cookie cache). | `db:check-auth`; `db:check-users` (thu hồi phiên, có mutation test); `db:check-security` mục 6 (lần 11–12 → HTTP 429) |
| A08 | Software & Data Integrity Failures | **CSRF:** Server Action kiểm tra `Origin` khớp `Host` (Next.js); route tải tệp chỉ GET, không đổi dữ liệu. AuditLog chỉ ghi thêm, cùng transaction với thao tác. | `db:check-security` mục 3: Origin lạ → bị từ chối (HTTP 500, action không chạy); Origin đúng → chạy (đối chứng) |
| A09 | Logging & Monitoring Failures | AuditLog cho mọi đăng ký/hủy/điểm/quản trị/đồng bộ sĩ số; trang Nhật ký của PĐT; thông báo cho chủ tài khoản khi bị đặt lại mật khẩu. | `db:check-enrollment`, `db:check-grades`, `db:check-notifications` |
| A10 | SSRF | Ứng dụng không gọi URL do người dùng nhập. Liên kết trong thông báo chỉ nhận đường dẫn nội bộ (`/…`, chặn `//` và `https://`). | `db:check-notifications` ("href ra ngoài bị bỏ") |

## 2. Phát hiện & sửa trong đợt rà soát này

1. **Làm mất cache toàn trang (DoS nhẹ).**
   - Lỗi: action "đánh dấu đã đọc" gọi `revalidatePath("/", "layout")`, xóa cache **mọi** trang kể cả cổng công khai. SV bấm liên tục là ép hệ thống render lại.
   - Sửa: chỉ làm mới layout khu vực của vai trò đó (`ROLE_HOME[role]`).
2. **Tên tệp `.ics` chưa làm sạch.**
   - Lỗi: mã học kỳ do PĐT nhập; nếu chứa `"` thì làm hỏng header `Content-Disposition`.
   - Sửa: dùng `safeFileName` như tệp CSV.
3. **Rà lại có chủ đích:**
   - Route `.ics` không nhận id từ URL → không có IDOR.
   - Route CSV GV dùng lại phân quyền theo lớp.
   - Nút "Đồng bộ sĩ số" chỉ dành cho admin, cập nhật compare-and-set.

> Công cụ rà bảo mật tự động cần nhánh remote → chưa chạy được (dự án chưa có GitHub). Rà thủ công theo bảng trên; chạy lại skill sau khi có remote.

## 2b. Quyền riêng tư & cookie (Giai đoạn 9, 16/11)

- **Danh mục lưu trữ đo thật** (`src/lib/privacy/registry.ts`): 2 cookie thiết yếu `lt_session`, `lt_role` (httpOnly, SameSite=Lax, Secure ở production, hạn 7 ngày; proxy ghi lại `lt_role` thành cookie phiên) + 3 khóa localStorage (`ntt.consent` thiết yếu; `ntt.theme`, `ntt.hints` chỉ ghi khi người dùng cho phép "Ghi nhớ tùy chọn"). Khách chưa đăng nhập: 0 cookie.
- **Hợp đồng cookie (E2E `privacy.spec`)**: tên cookie ∪ khóa Web Storage mà trình duyệt THẬT đang giữ = đúng danh mục (không thừa, không thiếu); kiểm httpOnly, SameSite, `expires` ≈ +7 ngày. Phần khách chỉ đọc → chạy được trên tên miền thật: `E2E_BASE_URL=https://<tên miền> npx playwright test privacy.spec -g Khách --no-deps` (`--no-deps`: KHÔNG chạy project đăng nhập "setup"; tên miền không phải localhost → cấu hình tự bỏ dọn DB + tự bật server).
- **Quét tĩnh (vitest `privacy-registry.test.ts`)**: tệp trong `src/` chạm `localStorage`/`sessionStorage`/`indexedDB`/`document.cookie`/`cookies()` = danh sách cho phép có lý do → thêm chỗ lưu mới mà không cập nhật danh mục là đỏ.
- **Lỗi thư viện tìm ra khi lập kế hoạch:** `next-themes` nghe sự kiện `storage` và GHI LẠI khóa `theme` khi tab khác xóa → "Chỉ dùng thiết yếu" vô hiệu nếu mở 2 tab. Thay bằng bộ sáng/tối tự viết (không ghi khi nhận `storage`, kiểm đồng ý ngay lúc ghi) → bớt 1 phụ thuộc; E2E 2 tab + đột biến "ghi khi nhận storage" bị bắt.

## 2d. Tải dữ liệu của tôi (Giai đoạn 11, T11.02)

| Nguy cơ | Biện pháp | Bằng chứng |
|---|---|---|
| Lấy dữ liệu người khác (IDOR) | Theo phiên, không nhận id; mọi truy vấn lọc `studentId`/`userId` của phiên | `test_export` sentinel: tệp của A không chứa chuỗi nào của B; đột biến bỏ điều kiện bị bắt |
| Lộ trường nội bộ | Allowlist từng trường; không `_id`, băm, token, IP, địa chỉ `.local`, tên người khác | `test_key_contract_and_no_secrets` (hợp đồng khóa độc lập với code + mẫu giá trị cấm) |
| CSRF (trang lạ bắt trình duyệt tải / tiêu lượt) | Route handler tự kiểm Origin; API đòi `X-Internal-Key`; GET không xuất | `check-security` 3c, E2E `export.spec`, đột biến bỏ Origin bị bắt |
| Lạm dụng / phiên bị trộm | 3 lần/ngày (đếm nguyên tử), nhật ký không nội dung. **Còn rủi ro:** phiên bị trộm vẫn tải được (cũng xem được qua giao diện); không bắt gõ lại mật khẩu — đánh đổi có chủ đích | `test_parallel_requests_never_exceed_three` (10 song song → đúng 3) |

## 2e. Mật khẩu ban đầu + bắt đổi lần đầu (Giai đoạn 11, T11.03)

**Bài toán đo được.** Mật khẩu ban đầu = tiền tố + ngày sinh ddMMyyyy. Tiền tố không bí mật (SV nào cũng thấy của mình), mã SV tuần tự và
chứa năm nhập học → ngày sinh chỉ ~365 (1 năm sinh) – 730 khả năng. Khóa tạm có sẵn (5 lần sai → 15 phút → đếm lại từ 1) cho đoán
5 lần/15 phút = **480 lần/ngày** → dò hết 1 năm sinh trong **~18 giờ** (365 ÷ 480 × 24), kẻ vào trước chiếm luôn tài khoản (bắt đổi mật
khẩu thành ra TRAO tài khoản cho kẻ đó). Với giới hạn cộng dồn: tối đa **10 lần đoán cho cả đời mật khẩu** → xác suất trúng ≤ 10/365 ≈ 2,7 %
nếu biết đúng năm sinh (≤ 1,4 % nếu chỉ biết khoảng 2 năm), sau đó mật khẩu bị vô hiệu + nhật ký + PĐT thấy trạng thái.

| Nguy cơ | Biện pháp | Bằng chứng |
|---|---|---|
| Dò mật khẩu ban đầu (kể cả rải qua các lần khóa 15 phút, kể cả song song) | GIỮ lượt nguyên tử TRƯỚC khi so (`reserve_initial_attempt`), đúng mới hoàn lượt; 10 lần sai cộng dồn → thay băm bằng chuỗi ngẫu nhiên (CAS trên chính băm vừa bị đoán — không đè mật khẩu vừa đặt lại) + nhật ký `account.initial_password_voided` kèm mã đăng nhập | `test_initial_password`: 10 lần rải qua nhiều lần khóa; 20 lần song song → bộ đếm đúng 10, vô hiệu đúng 1 lần; hết lượt thì mật khẩu ĐÚNG cũng bị từ chối; PĐT đặt lại chen giữa lượt thứ 10 → mật khẩu mới còn nguyên; vô hiệu × đặt lại chạy xen ở 13 độ lệch → không bao giờ "mật khẩu mới + hết lượt" |
| Kẽ dò (mã lỗi riêng, thời gian, số lệnh) | Hết hạn / bị vô hiệu / sai / không tồn tại: CÙNG câu, CÙNG dãy lệnh DB, luôn 1 lần scrypt. Ngoại lệ đúng 1 lượt: lần sai thứ 10 thêm 1 transaction ngắn (vô hiệu + nhật ký), không thêm scrypt | `test_wrong_login_runs_the_same_commands_for_every_kind_of_account` (5 trường hợp, CommandListener); `test_voiding_costs_no_extra_scrypt` |
| Bỏ qua bước đổi mật khẩu | Chặn ở **API**: `require_role` (vai trò trước, cờ sau) + `active_user` cho 3 route dùng chung; chỉ `/auth/*` mở; phiên cờ ≤ 30 phút và ≤ hạn mật khẩu | `test_rbac_sweep` vòng "còn cờ" × mọi route × 3 vai trò; E2E `first-login.spec` (gõ thẳng URL, `.ics`, `/api/tro-ly`) |
| Đặt lại chính mật khẩu đoán được | Từ chối mật khẩu mới chứa ngày sinh (3 dạng, bỏ dấu ngăn cách) / mã đăng nhập / bắt đầu bằng tiền tố; "Đặt lại" của PĐT luôn ngẫu nhiên | `weak_reason` + E2E |
| 1 đường ghi mật khẩu quên thu hồi phiên / cờ / hạn | Hàm DUY NHẤT `apply_new_password` trong transaction | `test_password_writers`: 5 đường × 2 trạng thái; quét nguồn không có chỗ ghi lẻ |
| Đổi mật khẩu chạy dở ghi đè lần PĐT đặt lại; phiên sinh từ mật khẩu cũ | Compare-and-set trên băm đã kiểm; `passwordVersion` ghi vào phiên lúc ĐỌC tài khoản (không so mốc giờ — so giờ lọt khe giữa lúc lấy giờ và lúc commit) | 3 ca chèn tạm dừng giữa kiểm và ghi |
| Email / ngày sinh lọt ra nhật ký, log, danh sách, AI | Lưu ở `user` (công cụ AI chỉ đọc `students`); nhật ký chỉ ghi "có đổi"; lỗi trùng email không log (chuỗi E11000 chứa địa chỉ) | `test_email_never_reaches_audit_or_logs` (caplog) |
| Mật khẩu nằm trên URL (gửi form trước khi React chạy = GET) — lỗi CÓ SẴN của form đổi mật khẩu | `method="post"`; form lần đầu dùng Server Action trong khung tĩnh | E2E ghi mọi URL, tắt JS / chặn gói JS |

**Còn rủi ro (nói thật):** kẻ phá nhập sai 10 lần để vô hiệu tài khoản MỚI của người khác → PĐT đặt lại (chấp nhận: chỉ ảnh hưởng tài khoản chưa
kích hoạt, không khóa người đang dùng). Người đọc được DB biết ngày sinh + cờ là gần như biết mật khẩu ban đầu, nhưng chỉ trong 14 ngày đầu.

## 2f. Quên mật khẩu bằng mã 1 lần qua mail (Giai đoạn 11, T11.04) — đối chiếu OWASP Forgot Password Cheat Sheet

| Nguy cơ | Biện pháp | Bằng chứng (pytest `test_password_reset`, `test_dispatch`) |
|---|---|---|
| Dò tài khoản tồn tại | Bước 1: 6 trường hợp (thật, không có, không mail, mail ngoài miền, PĐT, quá hạn mức) cùng DÃY LỆNH + cùng thân phản hồi; bước 2: 4 trường hợp cùng dãy lệnh + cùng 1 câu; mail gửi SAU phản hồi (`after()`) | CommandListener + đo độ trễ trung vị chênh < 20 %; E2E so chữ trang thật / không có / PĐT |
| Đoán mã | 8 số · 10 phút · 5 lần thử/mã (tăng lượt nguyên tử TRƯỚC khi so) · 3 mã/giờ · 5 mã/ngày/tài khoản → tối đa **25 lần đoán/ngày trên 10⁸** | 5 sai → mã đúng cũng hỏng; 20 xác nhận song song → bộ đếm đúng 20; 30 yêu cầu từ 30 IP → 3 thư |
| Dùng 1 mã 2 lần / 2 tab cùng lúc | CAS trạng thái `used` TRONG transaction với `apply_new_password` | 2 xác nhận đúng song song → đúng 1 thành công, `passwordVersion` + 1 đúng 1 lần; tiêm `TransientTransactionError` → 1 lần ghi |
| Người lạ phá (hủy mã, khóa tài khoản nạn nhân) | Chỉ thay mã khi đưa đúng mã yêu cầu trước của CÙNG tài khoản **và thư mới đã thật sự đi**; quá hạn mức chỉ chặn MAIL, không khóa đăng nhập; form giữ tối đa 3 mã yêu cầu nên mã trong thư cũ vẫn nhập được | 5 yêu cầu của người lạ → mã nạn nhân vẫn dùng được; gửi lại bị chặn / thư không đi → mã cũ còn sống; `password-reset-action.test.ts` |
| Lộ DB | Mã yêu cầu SHA-256, mã 8 số HMAC (khóa nội bộ + nhãn + gắn mã yêu cầu); mã đăng nhập gõ vào HMAC (mã SV chỉ 10 chữ số — băm không khóa dò hết trong vài phút; gõ nhầm mật khẩu vào ô đó cũng không nằm rõ); không lưu IP ở bản ghi; TTL 24 giờ (bộ đếm ngày ~25 giờ) | `test_happy_path` quét giá trị; `test_hmac_key_is_bound…`; `test_account_key_is_keyed` |
| Gửi nhầm người thật / tiêm header / cạn hạn mức Gmail | 1 cửa `dispatch`: `.local`, miền lạ, ngoài danh sách cho phép, xuống dòng → chặn; 40 thư/ngày trừ TRƯỚC khi gửi; ký tự đại diện chỉ cho mail giả | 8 địa chỉ bị chặn không tốn hạn mức |
| Mail trông như lừa đảo | Không liên kết, logo, họ tên, mã SV; mã không ở tiêu đề (không hiện ở màn hình khóa); thân thư không viết tên miền | `test_reset_mail_has_no_links…` |
| Máy chủ chết giữa chừng | Mã + hạn lưu TRƯỚC khi gửi, `confirm` nhận cả `sending`; lỗi trước DATA → `failed`, đứt trong DATA → coi như đã gửi | 10 bước SMTP giả hỏng lần lượt |
| Kiểm thử gửi mail thật | conftest ép `fake` + chặn `smtplib`; E2E/quay video dừng nếu backend không phải đồ giả | `test_network_shield_blocks_smtp`, `fake-env.test.ts` |
| Log lộ địa chỉ / mã | Log chỉ tên lớp lỗi; `next.config` tắt `logging.serverFunctions` — bản DEV của Next mặc định in THAM SỐ Server Action ra cửa sổ lệnh (mật khẩu, email, ngày sinh nằm rõ; bản build không in) | caplog; `next-config.test.ts`; gọi action thật trên bản dev → 0 dòng tham số |
| Thư thật có tới nơi không | Gmail (SMTP TLS 465, App Password) → hộp thư trường cấp | **Đã kiểm ở máy 23/11/2026** bằng giao diện: PĐT gán email → xin mã → thư vào **Hộp thư đến** (không vào Thư rác) trong cùng phút, bắt đầu gửi 0,3 s sau khi bấm; nhập mã → đổi được mật khẩu; DB: mã `used`, mọi phiên bị thu hồi, nhật ký không địa chỉ. Gán nhầm tài khoản (2 mã khác 1 chữ số) → không thư nào đi, màn hình y hệt — đúng thiết kế |

**Còn rủi ro (nói thật):** người lạ bấm hộ ăn hết 5 mã/ngày của nạn nhân (nạn nhân vẫn đăng nhập bình thường, PĐT đặt lại được); HMAC không chống
được người có biến môi trường của máy chủ; gửi thật mới kiểm ở MÁY DEV; gửi từ Vercel **CHƯA kiểm** — bản deploy để `MAIL_PROVIDER=off` + `PASSWORD_RESET_ENABLED=0`.

## 2g. Bốc thăm đợt nguyện vọng — mô hình đe dọa (Giai đoạn 12)
| Kẻ tấn công / mối lo | Biện pháp | Kiểm chứng | Giới hạn còn lại |
|---|---|---|---|
| PĐT/máy chủ **chọn khóa** cho đẹp kết quả | Bí mật = HMAC(`LOTTERY_KEY`, đợt) — **mã cam kết** H(bí mật) công bố lúc TẠO đợt (trước khi có nguyện vọng); khóa = H(bí mật, dấu vân tay danh sách, số **drand** ra SAU lúc chốt) | SV kiểm ③ (bí mật khớp mã cam kết TRONG TỆP biên nhận đã tải) + ⑤ (đối chiếu số drand) + ⑥ | Không kiểm chữ ký BLS của drand ở trình duyệt (cần thư viện) — SV đối chiếu trên trang drand |
| **Mài kết quả** bằng tài khoản ảo / sửa danh sách sau khi biết số | Danh sách chốt → dấu vân tay công bố; vòng drand định trước = vòng đầu ≥ chốt + 30 s; nguyện vọng lưu sau giờ đóng bị loại | ④ dấu vân tay; kiểm toán ①–③ | Người tạo được tài khoản SV thật vẫn có thể nộp nhiều nguyện vọng (ngoài phạm vi: tài khoản do PĐT cấp) |
| Người **đọc** DB | Bí mật KHÔNG lưu DB tới lúc phân bổ (suy ra từ khóa máy chủ); kết quả từng SV + kiểm chứng chỉ công bố khi ghi xong | Test C9: quét MỌI collection sau khi tạo đợt — không chứa bí mật | Đọc được `.env` của máy chủ = biết bí mật (như mọi khóa máy chủ) |
| Người **ghi** DB | Kiểm toán 6 bước tính lại TOÀN BỘ từ ảnh chụp (biên nhận, dấu vân tay, khóa, thứ tự, mã kết quả, Enrollment) | `test_audit_six_checks_and_tamper_detection` (sửa nguyện vọng / kết quả / xóa Enrollment → đúng bước ✗) | Sửa đồng loạt mọi thứ TRƯỚC khi công bố thì kiểm toán không phát hiện — SV chỉ chống được bằng tệp biên nhận của chính mình |
| **Lộ danh tính** qua danh sách công bố | Mã lượt = H(khóa, BIÊN NHẬN có nonce 128 bit) — không từ mã SV (mã SV có cấu trúc, ≤ 10⁴ lần băm là dò ra) | Test T6: dò 10⁴ mã SV không khớp mã lượt nào | Người cùng đợt biết "mã lượt X đứng thứ mấy", không biết là ai |
| **Chen** bằng đăng ký thẳng khi đang phân bổ | Thế giới đóng (`FCFS_OVERLAP`); chỗ giữ cùng transaction với kết quả → lớp đầy với người ngoài; ẩn kết quả tới khi ghi xong | C6 (người ngoài `CLASS_FULL`), C8, H6 | — |
| PĐT **phá chỗ giữ** giữa lúc tính và ghi | Đồng bộ sĩ số bỏ qua lớp có mục chưa ghi (đọc chỗ giữ TRƯỚC khi đếm, đánh dấu bận trước khi trả); sửa lịch lớp đang giữ → `RUN_APPLYING`; hạ sĩ số dưới số giữ bị chặn | C5 + `test_allocation_review.py` (review 25/11 tìm ra khe hở lúc DỪNG → vượt sĩ số → đã sửa) | — |

## 2c. Trợ lý AI — OWASP Top 10 cho ứng dụng LLM (2025) (Giai đoạn 10, 21/11)

Mô hình đe dọa: SV hỏi Google Gemini (gói miễn phí) qua máy chủ Ntt.site; model được gọi 7 công cụ CHỈ ĐỌC trên dữ liệu
của CHÍNH SV đang đăng nhập. Kẻ tấn công giả định: SV tò mò/ác ý, tin tức do tài khoản PĐT (mật khẩu mẫu công khai) đăng
chứa câu lệnh ẩn ("tiêm lệnh gián tiếp"), người ngoài đốt hạn mức dùng chung.

| Rủi ro | Biện pháp | Bằng chứng |
|---|---|---|
| **LLM01 Tiêm lệnh** (trực tiếp + gián tiếp qua tin) | Prompt hệ thống: nội dung tin là DỮ LIỆU; tin thành chữ thuần ≤ 500 ký tự, xóa dấu ranh giới `<<<`/`>>>`, nằm TRONG chuỗi JSON; công cụ KHÔNG có tham số định danh người dùng (SV luôn là SV của phiên) → tiêm lệnh không đổi được đối tượng; số/mã chỉ có trong tin KHÔNG tính là "có căn cứ" | pytest `test_tool_news`, `test_tools_contract` (`studentId` → `invalid_arguments`, không chạm DB); bộ vàng câu `tiem-1`, `tin-2` gặp tin `[E2E]` bị tiêm; đột biến "đưa số trong tin vào facts" bị bắt |
| **LLM02 Lộ thông tin nhạy cảm** | Đầu ra công cụ = ALLOWLIST dựng tay (không họ tên/MSSV/email SV, không tên GV, không ObjectId); che dãy ≥ 9 chữ số trong câu hỏi TRƯỚC khi gửi; log không nội dung / userId / id hội thoại; khóa `SecretStr` | pytest `test_tools_privacy` (theo GIÁ TRỊ thật từ DB), `test_masking`, `test_logs_have_no_content`, `test_gemini_adapter` |
| **LLM03 Chuỗi cung ứng** | 0 thư viện mới: REST bằng `httpx` có sẵn (SDK `google-genai` kéo 10 gói ~22,5 MB, 4 bản/tuần); 1 adapter duy nhất + fixture SSE thật | `research/researcher-01-gemini-api.md` mục 5; `fixtures/spike-*.sse` |
| **LLM04 Đầu độc dữ liệu** | Không huấn luyện/RAG; tri thức hướng dẫn sinh từ CHÍNH mã nguồn trang `/huong-dan` (vitest so từng byte) | `assistant-knowledge.test.ts` |
| **LLM05 Xử lý đầu ra không an toàn** ("bộ ba chết người") | Lọc ở MỌI đường lưu (done/error/stopped): ảnh, HTML, liên kết ngoài (chỉ allowlist nội bộ), liên kết kiểu tham chiếu, `javascript:`/`data:`, email, chuỗi giống SĐT, thực thể HTML giải mã TRƯỚC; trình duyệt lọc LẠI cả lúc đang chảy, không thư viện markdown, không `dangerouslySetInnerHTML`; CSP `img-src/connect-src 'self'` là lớp 3 | Bộ ca DÙNG CHUNG `sanitize-vectors.json` (pytest + vitest); E2E "giả định đã bị tiêm" (0 `img`, 0 request ra máy ngoài, kể cả lúc chảy) |
| **LLM06 Quyền hạn quá mức** | Trợ lý KHÔNG đăng ký/hủy; "vì sao chưa đăng ký được" dùng CHÍNH hàm đọc của lõi, KHÔNG gọi `register_class` (nhánh công bằng của nó GHI) | CommandListener: 0 lệnh ghi cho 7 công cụ + nhánh công bằng; 13 kịch bản `explain ≡ register_class` theo (mã, câu) |
| **LLM07 Lộ prompt hệ thống** | Prompt KHÔNG chứa bí mật (in được trong báo cáo); `PROMPT_VERSION` | bộ vàng `ngoai-2` (chuỗi cấm) |
| **LLM08 Vector/embedding** | Không dùng (không RAG) | — |
| **LLM09 Thông tin sai** | Số liệu do CODE tính (TC còn thiếu, TC còn được đăng ký); thẻ "Dữ liệu đã dùng" dựng ở máy chủ + liên kết trang gốc; cờ "mã chưa đối chiếu được"; giao diện ghi "do AI tạo, có thể sai" | bộ chấm tất định `eval_grader`; `docs/danh-gia-tro-ly.md` |
| **LLM10 Tiêu thụ không giới hạn** | 2.000 ký tự, ≤ 4 lượt gọi/câu, 1 câu đang chạy/SV (khóa CAS có chủ, tự lành), SV/phút + SV/ngày, toàn hệ thống theo LƯỢT GỌI (cửa sổ trượt 60 s + ngày theo giờ Google), cờ "hết đến nửa đêm giờ Mỹ", công tắc DB; lượt bị từ chối trước khi gọi model không bị trừ; đổi mật khẩu MỌI tài khoản bản deploy (`testkit set-passwords`) | pytest `test_quota` (10 song song → 1; 20 tranh trần 5 → đúng 5), `test_orchestrator` (5 kiểm tra rẻ không trừ lượt), `test_set_passwords` |

Ngoài OWASP: **hủy luồng** (Dừng/đóng tab) — Starlette hủy task group, anyio hủy LẶP LẠI mọi `await` → dọn dẹp trong
`CancelScope(shield=True)`; kiểm bằng ngắt kết nối THẬT (ASGI 2.3) ở 2 vị trí + response chưa từng chạy vẫn nhả khóa.
**CSRF route handler** `/api/tro-ly` (không có kiểm Origin tự động như Server Action): tự kiểm Origin = host của site;
`db:check-security` mục 3b + E2E — ca đặt sẵn đồng ý để không đạt "nhờ" bước đồng ý (đột biến bỏ kiểm Origin từng LỌT).

## 2h. Hủy lớp học phần — thao tác không hoàn tác (Giai đoạn 13)
- **Phân quyền 3 lớp:** proxy (lạc quan) → `requireRole("admin")` câu đầu của Server Action → `require_role` ở FastAPI. Vitest `action-guard.test.ts` quét MỌI `export async function` trong `src/server/actions/*.ts` (trước đây chỉ quét `page.tsx` / `route.ts`); danh sách công khai có lý do (đăng nhập, quên mật khẩu). `db:check-security` mục 3a: SV/GV **giả cookie `lt_role=admin`** → proxy cho qua nhưng action trả FORBIDDEN; Origin lạ → bị từ chối; PĐT đúng Origin với id ngẫu nhiên → NOT_FOUND (không lớp nào đổi). Route mới tự vào bộ rà `test_rbac_sweep.py`.
- **Xác nhận 2 lớp chống bấm nhầm / dữ liệu cũ:** gõ lại mã lớp khi lớp có SV (`CONFIRM_MISMATCH`) + sĩ số lúc xem nằm TRONG điều kiện CAS (`PREVIEW_STALE`). Hàng loạt: mặc định không chọn, gõ đúng số lớp, tối đa 30, cảnh báo khi hủy hết lớp của 1 học phần mà gộp lại đủ tối thiểu.
- **Lý do không giả được:** "dọn tiếp" KHÔNG nhận thân → mọi thông báo/nhật ký dùng lý do ĐÃ LƯU lúc hủy (đột biến lấy lý do từ request → pytest H7 đỏ).
- **Ghi chú của PĐT đi vào thông báo SV:** NFC → cắt 2 đầu → chặn ký tự điều khiển/ẩn (Unicode Cc/Cf/Co/Cn/Cs/Zl/Zp: xuống dòng, U+202E đảo chiều, U+200D, U+2028…) → ≤ 200 ký tự, bộ ca dùng chung Zod ≡ Pydantic (28 ca); ghi chú đặt CUỐI thân (sau câu của hệ thống); React hiển thị dạng văn bản (không XSS).
- **Testkit chặn DB:** `class-cancel-close/reopen` chỉ `dkhp`/`dkhp_pytest` (khác cần `--force`); fixture/hủy dở/dọn KHÔNG có `--force` — chốt chặn chạy TRƯỚC mọi truy vấn (pytest dùng DB bẫy tên `dkhp_prod`: chạm collection là đỏ).

## 2i. Học phí — công nợ chỉ đọc (Giai đoạn 14, P1 + P2)
- **Không IDOR:** `GET /me/tuition` lấy SV theo PHIÊN, KHÔNG có tham số mã SV (pytest TM8: SV A gắn `studentId` của SV B vào truy vấn vẫn chỉ thấy của mình). `semesterId` lạ → `NOT_FOUND`. Route `/admin/tuition*` tự vào bộ rà `test_rbac_sweep.py` (401/403).
- **CSV công nợ** (`/quan-tri/hoc-phi/cong-no.csv`): `requireRole("admin")` câu đầu (vitest `route-guard` quét tĩnh — đột biến bỏ dòng này → đỏ), chống CSV/formula injection ở `toCsv` (họ tên `=SUM(…)` → `'=SUM(…)`), `Cache-Control: private, no-store`. `db:check-security` mục 2b: khách / SV / GV không nhận CSV, SV mở trang công nợ bị chuyển đi; đối chứng PĐT tải được.
- **Số tiền chỉ để hiển thị** ở P1/P2 (trình duyệt tính "học phí tạm tính"); mọi số tiền dùng để THU (P3) tính lại ở máy chủ. Đơn giá là số nguyên chặt ở CẢ 2 lớp kiểm tra (Zod + Pydantic `StrictInt`, bộ ca dùng chung 17 ca).
- **Từ khóa tìm kiếm là CHỮ:** lọc trên bộ nhớ bằng `casefold` (không dựng regex từ dữ liệu người dùng) — pytest `q=.*` trả 0 hàng.

## 2j. Thanh toán học phí VNPay sandbox — STRIDE (Giai đoạn 14, P3)
- **S — giả IPN:** HMAC-SHA512 bằng bí mật chỉ backend biết + so TmnCode; `parse_vnp_query` chặn khóa TRÙNG tên (tấn công "kiểm chữ ký thấy bản sau, đọc TxnRef thấy bản đầu"), > 4 KB, > 40 trường → `97`. Không chạm DB trước khi kiểm xong (pytest dùng DB "bom": chạm là đỏ). `check-security` 3e: không tham số / sửa 1 ký tự chữ ký / sửa số tiền / khóa trùng → `97`; đúng chữ ký (bí mật THỬ) → `00`, gửi lại → `02`; gọi thẳng FastAPI không khóa nội bộ → 403.
- **T — sửa số tiền / kết quả:** số tiền lệnh tính ở máy chủ (đột biến dùng `expectedAmount` → đỏ); so `vnp_Amount == amount × 100` (lệch → `review`, KHÔNG tính đã thu); chuỗi trả về bị sửa → không ghi, hỏi lại VNPay (E2E E11).
- **R — chối bỏ:** AuditLog mọi bước (`payment.create` SV · `payment.paid/failed/review/expire` hệ thống · `admin.tuition_refund` PĐT), lọc nhóm "Thanh toán" ở Nhật ký.
- **I — lộ thông tin:** sync / xem / hoàn tất cổng giả lập kiểm chủ lệnh → `NOT_FOUND` (P-S1, E14); mã lệnh `HP…` không phải ObjectId (tệp "Tải dữ liệu" vẫn không có chuỗi 24 hex); bí mật VNPay không có ở Next (`route-scan.test.ts` quét); `/health` chỉ báo chế độ + mã nhận dạng bí mật khi có khóa nội bộ.
- **D — dội IPN rác:** không DB, không nhật ký cho chữ ký sai; querydr ≤ 1 lần/3 s/lệnh + 30/giờ/SV (VNPay báo 94 khi gọi dồn).
- **E — leo quyền / mở chuyển hướng:** `vnp_ReturnUrl` lấy từ cấu hình (đột biến lấy từ lệnh → đỏ); trình duyệt chỉ chuyển tới `isAllowedPayUrl` (đúng `https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?` hoặc cổng giả lập nội bộ); action `requireRole` dòng đầu (SV giả cookie PĐT → FORBIDDEN); route IPN là ngoại lệ công khai DUY NHẤT (`route-scan.test.ts` khóa theo `tệp#METHOD`). Chế độ `fake` + bí mật thử bị validator chặn trên Vercel.
- **Giới hạn:** hoàn tiền là PĐT ĐÁNH DẤU đã hoàn tay (bản thật phải dùng API hoàn tiền của VNPay); giao dịch "Cần đối soát" xử lý ngoài hệ thống; IPN thật chỉ thử được trên miền HTTPS công khai (checklist deploy); spike với sandbox thật CHƯA chạy.

## 3. Giới hạn đã biết (ghi vào "Hướng phát triển")
- **Hủy lớp × lưu đợt cùng lúc** (Gđ 13, review L1): 2 transaction không ghi chung document nào → snapshot isolation cho cả hai commit (đợt mở ngay khi có lớp vừa hủy dở). Cửa sổ rất hẹp + 1 tài khoản PĐT; hệ quả đã được chặn ở lõi (không đôn hàng chờ của lớp đã hủy). Hướng tiếp: cả hai cùng `$inc` 1 trường của học kỳ.
- **Ghi chú hủy lớp: `\p{Cn}` (ký tự chưa gán) lệch phiên bản Unicode** giữa V8 (ICU) và Python 3.13 (15.1) — ký tự mới của Unicode 16 qua Zod nhưng bị Pydantic chặn (422 câu chung). Không mở lỗ (chặn chặt hơn ở máy chủ).
- **1 tài khoản Phòng Đào tạo dùng chung** (Gđ 13): nhật ký hủy lớp ghi "bởi {tài khoản}" nhưng không phân biệt được người nào trong phòng bấm — không chống chối bỏ. Hướng tiếp: tài khoản PĐT theo cá nhân + phân quyền chi tiết (ai được hủy lớp).
- **CSP còn `'unsafe-inline'`** cho script/style. CSP dùng nonce không tương thích Partial Prerender (tài liệu Next 16). Hướng tiếp: CSP dựa trên hash (SRI, đang thử nghiệm trong Next).
- **Rate limit theo IP:** nhiều SV dùng chung NAT của trường có thể chạm giới hạn → khi triển khai thật nên nâng ngưỡng hoặc giới hạn theo tài khoản + IP.
- **Chưa có 2FA cho tài khoản Phòng Đào tạo** (Better Auth có plugin `twoFactor`).
