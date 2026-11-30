# Triển khai Ntt.site lên Vercel + MongoDB Atlas (T4.11 chuẩn bị · T6.06 cập nhật cho 2 dịch vụ · T3.06 thực hiện)

> Tài liệu chuẩn bị trước để lúc deploy chỉ cần làm theo, khoảng 45–60 phút. Sơ đồ triển khai: `docs/so-do/so-do-he-thong.md` mục 4.
> Từ Giai đoạn 6 hệ thống gồm **2 dịch vụ** dùng chung 1 repo: **frontend Next.js** (thư mục gốc) và **backend FastAPI** (`backend/`).
> Trình duyệt chỉ nói chuyện với Next; Next gọi FastAPI server-to-server (kèm `X-Internal-Key` cho mọi yêu cầu ghi).
> **Đã kiểm chứng trên máy (T6.06):** `npm run build` (có backend chạy) sạch; E2E 62/62 trên bản production (`next start` + FastAPI).

## 0. Cần Minh chuẩn bị
| Thứ | Ghi chú |
|---|---|
| Tài khoản GitHub | Repo **private** (tùy chọn public sau bảo vệ). Đẩy nhánh `master`. |
| Tài khoản Vercel (Hobby, miễn phí) | Đăng nhập bằng GitHub → tạo **2 dự án** từ CÙNG repo (mục 3, 4). |
| Tên miền (tùy chọn) | Gắn cho dự án **frontend**. Không có thì dùng `*.vercel.app`. Backend dùng `*.vercel.app` là đủ (người dùng không thấy). |
| Quyền vào MongoDB Atlas | Cluster đang dùng: **AWS Singapore (ap-southeast-1)**, M0. |

## 1. Những điểm đã rà cho môi trường serverless
| Rủi ro | Trạng thái | Bằng chứng |
|---|---|---|
| Nhiều instance → rate limit / khóa tạm trong bộ nhớ không đúng | ✅ Lưu **trong DB** (`login_attempts` TTL 60 s, `loginlocks`, cập nhật nguyên tử) | `backend/app/services/auth_service.py` |
| Mở kết nối DB mới mỗi request | ✅ 1 `AsyncMongoClient` cho mỗi tiến trình (dùng lại giữa các request của cùng instance) | `backend/app/core/db.py` |
| Khởi động lạnh tạo index | ✅ `ensure_indexes` lúc khởi động là idempotent; dữ liệu cũ trùng → ghi log, KHÔNG chặn khởi động | `backend/app/repositories/indexes.py` |
| Máy chủ chạy giờ UTC | ✅ Mọi ngày giờ theo giờ VN (`src/lib/datetime.ts`, `backend/app/domain/datetime_vn.py`) | ADR 10/11 |
| **Function xa DB** (Vercel mặc định chạy ở Mỹ `iad1`; Atlas ở Singapore → ~200 ms mỗi lệnh DB) | ✅ Cả 2 dự án `"regions": ["sin1"]` (Singapore) — `vercel.json` ở gốc + `backend/vercel.json` | |
| Next gọi FastAPI qua Internet | ✅ Cùng vùng `sin1` → độ trễ thấp; ghi có `X-Internal-Key` (so sánh hằng thời gian), thiếu khóa → 403 | `backend/app/api/middleware.py` |
| Trình duyệt gọi thẳng backend | ✅ Rewrites chỉ mở `/api/py/health`; backend tắt `/docs` + `/openapi.json` khi `NODE_ENV=production` | `next.config.ts`, `backend/app/main.py` |
| **Build Next cần backend** (trang công khai `'use cache'` được prerender lúc build → gọi API) | ⚠ Deploy **backend TRƯỚC**, đặt `API_URL` của dự án frontend trỏ tới backend đã chạy, rồi mới build frontend | review T6.04, mục 4 |
| Phiên bản runtime khác máy dev | ✅ Node `engines` 24.x; Python 3.13 (`backend/.python-version`, `requires-python`) | |
| CSP/HSTS chỉ bật ở production → lỗi chỉ lộ khi deploy | ✅ Đã chạy toàn bộ E2E trên bản production | T6.06 |
| Ghi DB demo chung với DB máy dev | ⚠ Dùng **database riêng** `dkhp_prod` (cùng cluster) — mục 2 | |

## 2. MongoDB Atlas
1. **Database riêng cho bản công khai:** đổi tên DB trong chuỗi kết nối: `...mongodb.net/dkhp_prod?retryWrites=true&w=majority`.
   - Lý do: E2E, test tải, `seed` trên máy đều ghi vào `dkhp` → dùng chung thì chạy test ở nhà sẽ đổi dữ liệu trang đang demo.
2. **Network Access:** thêm `0.0.0.0/0` (Vercel không có IP cố định ở gói Hobby). Bù lại: user DB mật khẩu dài ngẫu nhiên; (khuyến nghị) user riêng cho Vercel, quyền `readWrite` CHỈ trên `dkhp_prod`.
3. **Nạp dữ liệu demo vào `dkhp_prod`** (chạy trên máy, PowerShell). Biến môi trường đặt trong shell **thắng** `.env.local`:
   ```powershell
   $env:MONGODB_URI = "mongodb+srv://<user>:<mật khẩu>@<cluster>/dkhp_prod?retryWrites=true&w=majority"
   npm run seed
   Remove-Item Env:MONGODB_URI   # BẮT BUỘC: gỡ ngay, tránh lệnh sau ghi nhầm vào DB production
   ```
   ⚠ `seed` **XÓA SẠCH** database đích rồi tạo lại (từ chối chạy khi `NODE_ENV=production` nếu không có `--force`). Chạy lại trước buổi bảo vệ để dữ liệu demo sạch.

## 3. Vercel — dự án BACKEND (làm trước)
1. Add New → Project → chọn repo → **Root Directory: `backend`**. Vercel nhận ứng dụng FastAPI (`app/main.py`, biến `app`) và cài gói từ `pyproject.toml`/`uv.lock`.
2. **Environment Variables** (Production):
   | Biến | Giá trị |
   |---|---|
   | `MONGODB_URI` | chuỗi kết nối tới `dkhp_prod` (mục 2) |
   | `INTERNAL_API_KEY` | chuỗi ngẫu nhiên MỚI (không dùng lại bản ở máy): `node -p "require('crypto').randomBytes(32).toString('base64url')"` |
   | `NODE_ENV` | `production` (tắt `/docs`, `/openapi.json`) |
   | `AI_PROVIDER` | `gemini` (Trợ lý AI; `off` = tắt hẳn). ⚠ KHÔNG đặt `fake` (backend từ chối khởi động khi `VERCEL_ENV=production`) |
   | `GEMINI_API_KEY` | khóa của **project Google RIÊNG cho bản deploy** (hạn mức tính theo PROJECT — dev/đánh giá không ăn lượt bản deploy). CHỈ đặt ở dự án backend |
   | `AI_GLOBAL_CALLS_PER_MINUTE` / `AI_GLOBAL_CALLS_PER_DAY` | 80% hạn mức THẬT của project đó (AI Studio → Rate limit), vd. 12 / 400 với 15 RPM · 500 RPD |
   | `DEFAULT_PASSWORD_PREFIX` | (Gđ 11) tiền tố mật khẩu ban đầu của SV mới; TRỐNG = ngẫu nhiên. ⚠ KHÔNG dùng mẫu thật của trường; `E2e@` bị từ chối trên Vercel |
   | `EDU_EMAIL_DOMAINS` | (Gđ 11) tên miền email trường cấp được nhập, cách nhau dấu phẩy; TRỐNG = không nhập được |
   | `MAIL_PROVIDER` | (Gđ 11) **`off`** (mặc định — xem mục 5.10). `fake` bị từ chối trên Vercel |
   | `LOTTERY_KEY` | (Gđ 12) khóa bốc thăm — chuỗi ngẫu nhiên ≥ 32 byte (`python -c "import secrets; print(secrets.token_hex(32))"`), sinh RIÊNG cho bản deploy. ⚠ **KHÔNG đổi khi còn đợt nguyện vọng chưa xong**: mã cam kết đã công bố sẽ không khớp → phân bổ bị từ chối (`KEY_MISMATCH`). Trống = không tạo được đợt nguyện vọng |
   | `PUBLIC_RANDOMNESS` | (Gđ 12) **`drand`** (số ngẫu nhiên công cộng League of Entropy; máy chủ tự kiểm sha256(chữ ký)). `off` = không dùng (trang ghi rõ đảm bảo yếu hơn) — dùng khi drand không truy cập được. `fake` bị từ chối trên Vercel |
3. Deploy → kiểm tra `https://<backend>.vercel.app/health` trả `{"ok":true,...}`; `curl -X POST https://<backend>.vercel.app/auth/login` (không khóa) → **403**.
4. Nếu Vercel không tự nhận FastAPI ở `app/main.py` (cách nhận diện có thể đổi theo phiên bản Vercel): tạo `backend/api/index.py` chỉ gồm `from app.main import app` và thêm vào `backend/vercel.json` khóa `"rewrites": [{"source": "/(.*)", "destination": "/api/index"}]` — kiểm lại bằng bước 3.

## 4. Vercel — dự án FRONTEND
1. Add New → Project → CÙNG repo → Root Directory để trống (thư mục gốc). Framework tự nhận Next.js.
2. **Environment Variables** (Production + Preview):
   | Biến | Giá trị |
   |---|---|
   | `API_URL` | `https://<backend>.vercel.app` (không có `/` cuối) — dùng cả LÚC BUILD (prerender trang công khai) |
   | `INTERNAL_API_KEY` | **giống hệt** biến của dự án backend |
   | `PASSWORD_RESET_ENABLED` | (Gđ 11) chỉ đặt `1` khi gửi thử từ Vercel đã đạt (mục 5.10); bỏ trống = tắt |
   - Frontend KHÔNG cần `MONGODB_URI` (Next không kết nối DB từ T6.06).
3. Deploy (backend phải đang chạy — mục 1 hàng "Build Next cần backend") → mở link → kiểm tra mục 5.
4. Gắn tên miền: Settings → Domains → thêm tên miền → trỏ DNS theo hướng dẫn → **Redeploy**. Đăng nhập/đăng xuất đi qua Server Action (Next so `Origin` với `Host` của chính request) → tên miền nào cũng chạy, không cần cấu hình thêm.

## 5. Kiểm tra sau deploy (~10 phút)
1. Trang chủ, thông báo, CTĐT mở được; `curl -I https://<tên miền>` có `Strict-Transport-Security`, `Content-Security-Policy`, KHÔNG có `X-Powered-By`.
2. Đăng nhập 3 tài khoản demo (`README.md`) → đúng khu vực.
3. SV: đăng ký 1 lớp → TKB → tải `.ics` → hủy. Chuông có 2 thông báo.
4. GV: tải CSV 1 lớp. PĐT: bảng điều khiển, nhật ký có 2 dòng vừa rồi.
5. Sai mật khẩu 5 lần với 1 tài khoản thử → bị khóa tạm (chứng minh khóa tạm chạy trên serverless — trạng thái trong DB).
6. (Tùy chọn) Đo khởi động lạnh của backend: lần đầu gọi `/health` sau ~15 phút không dùng → ghi số liệu cho báo cáo.
7. Lighthouse trên link thật (Chrome DevTools → Lighthouse) → ảnh cho báo cáo mục 5.7.
8. **Hợp đồng cookie trên tên miền thật** (Giai đoạn 9, chỉ đọc — không đăng nhập, không ghi DB): `E2E_BASE_URL=https://<tên miền> npx playwright test privacy.spec -g Khách --no-deps` (`--no-deps`: KHÔNG chạy project đăng nhập "setup"; tên miền không phải localhost → cấu hình tự bỏ dọn DB + tự bật server) → 8 trang công khai 0 cookie, chỉ `ntt.consent` (`/quen-mat-khau` là trang 404 khi tính năng tắt — vẫn phải 0 cookie); `/quyen-rieng-tu` đủ 5 dòng danh mục + mục "Máy chủ lưu gì". Mở trang bằng cửa sổ ẩn danh → banner "Ntt.site dùng cookie" hiện ở đáy.

11. **Học phí** (Giai đoạn 14): ⚠ **cập nhật từ bản trước Gđ 14 → deploy BACKEND TRƯỚC, frontend sau** (NGƯỢC thứ tự của Gđ 11). Lý do: form học kỳ mới gửi thêm 2 khóa `tuitionPerCredit`/`tuitionDueDate` — backend cũ âm thầm bỏ khóa lạ → PĐT tưởng đã lưu đơn giá; còn backend mới + frontend cũ thì an toàn (khóa VẮNG = giữ nguyên giá). Không cần biến môi trường mới cho P1 + P2. Sau deploy: vào Học kỳ → đặt "Đơn giá 1 tín chỉ" cho học kỳ hiện tại (DB `dkhp_prod` không có seed học phí) → SV thấy học phí tạm tính ở trang đăng ký + trang Học phí. Quay lui: đưa cả 2 dự án về cùng nhau (dữ liệu 2 khóa mới để lại vô hại — bản cũ không đọc).
   - **P3 — thanh toán VNPay sandbox** (biến ở dự án BACKEND): `PAYMENT_PROVIDER=vnpay`, `VNPAY_TMN_CODE`, `VNPAY_HASH_SECRET` (≥ 32 ký tự, CHỈ backend), `PAYMENT_RETURN_URL=https://<miền>/sinh-vien/hoc-phi/ket-qua`, `VNPAY_PAY_URL` + `VNPAY_API_URL` theo host ghi trong THƯ cấp mã (mã cấp từ 11/2026: `https://sandbox.vnpaytest.vn/paymentv2/vpcpay.html` + `https://sandbox.vnpaytest.vn/merchant_webapi/api/transaction`; bỏ trống = `sandbox.vnpayment.vn`), tùy chọn `VNPAY_SERVER_IP`. Validator TỪ CHỐI khởi động nếu: host VNPay ∉ {`sandbox.vnpayment.vn`, `sandbox.vnpaytest.vn`}, `fake`, bí mật THỬ / mã `E2ETEST1`, URL trả về không https. Thứ tự: deploy với `PAYMENT_PROVIDER=off` → đặt biến → bật `vnpay` → trả thử 1 lần bằng thẻ NCB (`9704198526191432198`, NGUYEN VAN A, 07/15, OTP 123456).
   - **IPN thật (BẮT BUỘC thử ở checklist T3.06):** đăng nhập merchantv2 sandbox → website → IPN URL = `https://<miền>/api/thanh-toan/vnpay-ipn` (1 URL/terminal). Dùng bản PRODUCTION (Deployment Protection mặc định chỉ chặn preview); preview thì tắt Protection hoặc thêm `x-vercel-protection-bypass` [CHƯA kiểm]. Chưa thử được IPN → vẫn đúng nhờ trang trả về có chữ ký + querydr (ADR 1).
   - **Quay lui P3:** đặt `PAYMENT_PROVIDER=off` (tắt tạo lệnh; IPN / đồng bộ / hết hạn VẪN chạy) → chờ ≥ 1 giờ (cửa sổ VNPay thử lại IPN 10 × 5′) + 0 lệnh `pending` → mới đưa mã về bản P2.

10. **Vòng đời mật khẩu** (Giai đoạn 11):
   - **Lần deploy ĐẦU TIÊN**: backend trước như mục 3–4 (build Next cần backend). **Cập nhật từ bản TRƯỚC Giai đoạn 11**: deploy **FRONTEND trước, backend sau** — frontend mới đọc `mustChangePassword ?? false` và tự chịu được backend cũ (`/admin/account-policy` chưa có → coi như chưa cấu hình); làm ngược lại thì người còn cờ đổi mật khẩu gặp trang lỗi (frontend cũ không biết cờ). **Quay lui = đưa CẢ 2 dự án về cùng nhau** — và TRƯỚC đó vào Người dùng → đặt lại mật khẩu mọi tài khoản còn "Chưa kích hoạt": bản cũ không biết cờ, hạn 14 ngày hay trần 10 lần sai → mật khẩu theo ngày sinh của họ thành mật khẩu thường, dò được. Phiên đăng nhập cũ vẫn dùng được (không có `passwordVersion` = phiên bản 0).
   - **Quên mật khẩu mặc định TẮT**: `MAIL_PROVIDER=off` (backend) + KHÔNG đặt `PASSWORD_RESET_ENABLED` (frontend) → không có liên kết, `/quen-mat-khau` trả 404, trang Quyền riêng tư không nhắc tới. ⚠ **Gửi SMTP từ Vercel CHƯA kiểm** (theo tài liệu Vercel: cổng 25 bị chặn, 465/587 mở). Muốn bật: đặt `MAIL_PROVIDER=smtp`, `MAIL_SMTP_USER`, `MAIL_SMTP_PASSWORD` (App Password của Gmail RIÊNG dự án), `MAIL_ALLOWED_RECIPIENTS` (từng địa chỉ — không có ký tự đại diện), `EDU_EMAIL_DOMAINS` ở dự án backend **bản preview** → thử 1 thư thật → đạt mới đặt `PASSWORD_RESET_ENABLED=1` ở frontend và **build lại** (công tắc đọc lúc build cho trang tĩnh). Kiểm `after()` có chạy trên Vercel: thư tới trong ~10 s sau khi bấm "Gửi mã".
   - Demo gửi mail thật chạy ở MÁY DEV (`.env.local`; **đã gửi thử đạt 23/11**: thư vào Hộp thư đến. Nên dùng Gmail riêng của dự án — người nhận thấy ảnh đại diện + địa chỉ của tài khoản gửi; xong thì thu hồi App Password; tên App Password không chứa dấu chấm), gán email cho tài khoản ở hộp "Email & ngày sinh" SAU khi seed (seed đặt lại email nội bộ).
   - PĐT quên mật khẩu: `testkit set-password --user phongdaotao --db dkhp_prod` (chỉ đổi 1 tài khoản).
   - Video `dang-nhap` quay ở chế độ BẬT (có liên kết "Quên mật khẩu?"); deploy để TẮT thì trang thật không có liên kết đó — muốn khớp tuyệt đối thì quay lại với `PASSWORD_RESET_ENABLED` trống.

9. **Trợ lý AI** (Giai đoạn 10) — thứ tự BẮT BUỘC: deploy với `AI_PROVIDER=off` → **`testkit set-passwords`** (dưới) → mới đặt `AI_PROVIDER=gemini` + redeploy backend. Đo "chảy dần" qua cả 2 function: `node scripts/measure-stream.mjs https://<tên miền>` (cần phiên SV — xem đầu tệp script); mọi mảnh tới cùng lúc ở cuối = có chặng gom luồng (NDJSON vẫn đúng, chỉ mất hiệu ứng). Thời lượng: route `/api/tro-ly` khai `maxDuration = 60`; backend tự dừng 1 câu ở 45 s — ở dự án BACKEND đặt **Settings → Functions → Max Duration ≥ 60 s** nếu mặc định thấp hơn (không để trong `backend/vercel.json`: mẫu đường dẫn hàm có thể không khớp entrypoint FastAPI zero-config → build lỗi). ⚠ **Kiểm trên bản preview (review)**: bấm **Dừng** giữa câu trả lời chậm rồi hỏi NGAY — nếu bị "đang trả lời câu trước" quá ~5 s, nền tảng chưa chuyển ngắt kết nối từ trình duyệt sang function → bật tùy chọn hủy request của Vercel Functions (tên tùy chọn tra ở tài liệu Vercel hiện hành — CHƯA kiểm) cho CẢ 2 dự án. Trình duyệt đã tự thử lại 3 lần × 1,5 s sau khi Dừng; khóa vẫn tự lành sau tối đa 90 s.
   - **Đổi mật khẩu MỌI tài khoản** trên `dkhp_prod` (README công khai mật khẩu mẫu → ~300 tài khoản đốt được hạn mức dùng chung): ở máy, `MONGODB_URI` trỏ cluster thật rồi `uv run --directory backend python -m app.scripts.testkit set-passwords --db dkhp_prod --keep 2451010001` — `--keep <tên>` HỎI mật khẩu giữ lại (không lộ trong lịch sử shell); thêm `--keep phongdaotao --keep gv001` nếu cần. Tài khoản không có bản ghi mật khẩu được báo ở `skipped`. Mật khẩu ngẫu nhiên ghi ra `.cache/mat-khau-dkhp_prod.txt` (gitignore, chỉ ở máy Minh; KHÔNG in ra màn hình); mọi phiên bị thu hồi; từ chối chạy trên `dkhp`. Giải luôn việc "PĐT chưa tự đổi được mật khẩu". Seed lại `dkhp_prod` = đặt lại mật khẩu mẫu → chạy lại lệnh này.
   - **Ngày bảo vệ**: không chạy bộ vàng; cần tắt nhanh → `testkit assistant-switch off` (công tắc trong DB, không cần deploy); hết hạn mức → giao diện báo "mở lại khoảng 15:00" (Google đặt lại lúc nửa đêm giờ Mỹ). Dự phòng: video Minh quay tay màn hình Trợ lý với model thật.
   - ⚠ Gói miễn phí: Google dùng nội dung để cải thiện sản phẩm, người duyệt có thể đọc → CHỈ dữ liệu demo. Triển khai thật phải dùng gói trả phí + hồ sơ chuyển dữ liệu ra nước ngoài (Luật 91/2025 — tham khảo).

## 6. Test tải trên bản thật — chỉ chạy NHẸ
- Gói Hobby của Vercel và Atlas M0 có giới hạn dùng hợp lý; số liệu đầy đủ đã đo ở máy (`docs/kiem-thu-tai.md`).
- Nếu muốn 1 dòng số liệu "trên Internet": `LOAD_STUDENTS=10`, `BASE_URL=https://<tên miền>`, `MONGODB_URI` trỏ `dkhp_prod` → `npm run load:prepare` (cần `npm run build` ở máy — để lấy id Server Action TRÙNG bản đang chạy thì build đúng commit đã deploy) → `load:race` → `load:verify` → `load:cleanup`. KHÔNG chạy kịch bản 200 SV vào bản thật.

## 7. Lưu ý vận hành khi demo
- ⚠ **CHECKLIST TRƯỚC DEPLOY (Giai đoạn 8, RT1): đổi mật khẩu MỌI tài khoản mẫu trên `dkhp_prod`** — `phongdaotao`, `gv001`, `2451010001` (và tài khoản SV mẫu khác nếu dùng khi bảo vệ). Lý do: mật khẩu mẫu `LoTrinh@2026` công khai trong README, và **video hướng dẫn công khai trên `/huong-dan` cho thấy tên đăng nhập** (mật khẩu trong video đã che). Từ T7.07 giao diện trông như sản phẩm thật → không để ai đăng nhập PĐT bằng mật khẩu mẫu. Cách: **SV/GV** — đăng nhập PĐT → Người dùng → "Đặt lại mật khẩu" (mật khẩu tạm hiện 1 lần; chủ tài khoản đổi lại ở trang Tài khoản). **PĐT (`phongdaotao`)** — ⚠ CHƯA có giao diện đổi mật khẩu cho vai trò PĐT (menu người dùng PĐT không có trang Tài khoản; "Đặt lại mật khẩu" chỉ áp cho SV/GV — có từ trước Gđ 8) → `testkit set-passwords` (mục 5.9 — đổi MỌI tài khoản 1 lần) hoặc, chỉ 1 tài khoản, `testkit set-password --user phongdaotao --db dkhp_prod` (T11.03 — hỏi mật khẩu 2 lần, thu hồi phiên của riêng tài khoản đó). Trước buổi bảo vệ chạy lại `seed` (mục 2.3) — seed đặt lại mật khẩu mẫu → đổi lại lần nữa.
- **Video hướng dẫn** (`public/media/huong-dan/*.webm|jpg`, ≈ 5 MB) do CDN của Vercel phục vụ (hỗ trợ Range — tua được); `next.config.ts` đặt `Cache-Control: public, max-age=604800` (KHÔNG immutable) + `X-Robots-Tag: noindex` cho `/media/huong-dan/:file*`. URL kèm `?v=<hash>` nên quay lại video là đổi URL. Sau deploy: mở `/huong-dan`, bấm 1 bước → video tua đúng chỗ; `curl -I <tên miền>/media/huong-dan/dang-nhap-may.webm` có 2 header trên.
- DB đã có dữ liệu từ trước T7.07 (tin PĐT đăng có `sourceName` "Phòng Đào tạo (Lộ Trình)", nhật ký có tên cũ) → `seed` lại, hoặc 1 lần `updateMany` trên `news.sourceName`.
- Nhật ký hệ thống (`/quan-tri/nhat-ky`) ghi mọi thao tác → biết ai đã đổi gì.
- Cluster miễn phí M0 có thể bị Atlas tạm dừng nếu lâu ngày không có kết nối (theo chính sách hiện hành của Atlas) — mở link vài ngày một lần trước bảo vệ; kiểm tra trạng thái cluster trên trang Atlas trước buổi bảo vệ.

## 8. Bản đang chạy (T3.06 — deploy 30/11/2026)
| Mục | Giá trị |
|---|---|
| Địa chỉ | **https://nttsite.site** (`www.nttsite.site` và `http://` → 308 về `https://nttsite.site`) |
| Dự án Vercel | frontend `nttsite` (thư mục gốc, Next.js) · backend `dkhp-portal` (**Root Directory = `backend`**) — cả 2 vùng `sin1` |
| Database | Atlas cluster M0 Singapore, database `dkhp_prod`, user riêng chỉ `readWrite@dkhp_prod` |
| DNS (Namecheap) | `A @ → 216.198.79.1` · `CNAME www → <mã>.vercel-dns-017.com` (lấy đúng giá trị trang Domains của Vercel) |
| Biến backend | `MONGODB_URI`, `INTERNAL_API_KEY`, `NODE_ENV`, `AI_PROVIDER=gemini`, `GEMINI_API_KEY` (project Google RIÊNG cho bản thật), `AI_GLOBAL_CALLS_PER_MINUTE=12`, `AI_GLOBAL_CALLS_PER_DAY=400`, `MAIL_PROVIDER=off`, `LOTTERY_KEY`, `PUBLIC_RANDOMNESS=drand`, `PAYMENT_PROVIDER=vnpay`, `VNPAY_TMN_CODE`, `VNPAY_HASH_SECRET`, `PAYMENT_RETURN_URL`, `VNPAY_PAY_URL`, `VNPAY_API_URL` (kiểu Secret) |
| Biến frontend | `API_URL` (địa chỉ backend), `INTERNAL_API_KEY` (giống backend) |

**Đã kiểm trên bản thật (30/11):** `/health` → `dkhp_prod` + replica set · ghi không khóa nội bộ → 403 · `/docs` → 404 · HSTS + CSP, không `X-Powered-By`, `noindex` · đăng nhập 4 tài khoản dùng khi bảo vệ (sau `testkit set-passwords`: 325 tài khoản đổi mật khẩu) · **thanh toán VNPay sandbox thật: trả thẻ NCB 20.000.000 đ → "Đã thanh toán", giao dịch được xác nhận bởi IPN thật (`confirmedBy: ipn-endpoint`) trước khi trang trả về tới, đúng 1 thông báo** · IPN không chữ ký → `97`.

**Bài học khi deploy:**
- Backend có Root Directory = `backend` → mã chạy trên máy chủ KHÔNG đọc được tệp ở gốc repo (từng làm `/public/programs` 500 → build frontend hỏng khi prerender `/chuong-trinh-dao-tao`). Danh mục ngành chép vào `backend/app/data/programs.json`; `backend/tests/test_runtime_files.py` canh (mã chạy trên máy chủ không dùng `REPO_ROOT`, bản sao khớp dữ liệu crawl).
- Mã merchant VNPay sandbox cấp từ 11/2026 dùng host `sandbox.vnpaytest.vn` (đặt `VNPAY_PAY_URL`/`VNPAY_API_URL`); querydr của sandbox đang trả `99 Unexpected error` cho mọi yêu cầu (lỗi phía VNPay) — hệ thống vẫn đúng nhờ IPN + trang trả về có chữ ký (ADR 1) và lệnh chờ tự hết hạn (ADR 2).
- Đổi tên miền chính: Vercel mặc định chuyển `nttsite.site → www`; IPN của VNPay không đi theo chuyển hướng → đặt `nttsite.site` là Production, `www` chuyển về nó (sửa dòng `nttsite.site` TRƯỚC).
- Cập nhật code: đẩy lên nhánh `main` → Vercel tự deploy cả 2 dự án. Đổi API của backend thì chờ backend **Ready** rồi **Redeploy** frontend (build frontend gọi backend để prerender).
- Đổi biến môi trường trên Vercel chỉ có tác dụng ở lần deploy SAU khi lưu (biến nạp lúc deploy) — lần Redeploy chạy trước lúc sửa `AI_PROVIDER` vẫn báo `ai: off`; Redeploy lại mới nhận.
- Seed lại `dkhp_prod` (trước buổi bảo vệ) = mật khẩu mẫu quay lại → chạy lại `testkit set-passwords --db dkhp_prod --keep …` ngay sau đó.
