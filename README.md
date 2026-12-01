# Ntt.site — Cổng thông tin đào tạo & Đăng ký học phần trực tuyến

> Khóa luận tốt nghiệp ngành Kỹ thuật phần mềm. **Ntt.site** là cổng độc lập — **không phải** trang chính thức của Trường ĐH Nguyễn Tất Thành.
> Giao diện viết như sản phẩm thật (không hiện chữ "demo"); chân trang ghi "Ntt.site là sản phẩm khóa luận tốt nghiệp, không phải cổng thông tin chính thức của Trường Đại học Nguyễn Tất Thành", dưới form đăng nhập nhắc không dùng mật khẩu cổng của trường.
> Nội dung công khai (tin tức, khoa/viện, ngành) lấy từ cổng Phòng Quản lý Đào tạo, có ghi nguồn. Tài khoản, điểm, lớp học phần là **dữ liệu giả**.
> Phát triển với sự hỗ trợ của **Claude Code** (trợ lý lập trình AI).

Ntt.site gom **tin tức đào tạo, chương trình đào tạo, đăng ký học phần, thời khóa biểu và kết quả học tập** vào một cổng duy nhất cho 3 vai trò. Hệ thống tham chiếu của trường tách các phần này ra nhiều trang riêng (xem `docs/khao-sat-he-thong.md`).

## Điểm đổi mới (Giai đoạn 5)

| | Cái mới | Thuật toán / thiết kế | Bằng chứng |
|---|---|---|---|
| 🗺️ | **Bản đồ tuyến CTĐT + dự kiến tốt nghiệp** — học kỳ là ga, tiên quyết là đường nối; tô **chuỗi găng** (trễ 1 môn là trễ tốt nghiệp); "nếu rớt môn này thì trễ bao lâu?" | DAG tiên quyết → Kahn + quy hoạch động (đường dài nhất) → xếp lịch danh sách có giới hạn tín chỉ → slack | 15 unit + mutation test; SV demo: dự kiến HK2 2027–2028, 0,09 ms |
| 🧩 | **Xếp thời khóa biểu tự động** — chọn học phần + sở thích (tránh tiết sớm, gom ngày, trống 1 thứ…) → 5 phương án không trùng lịch, áp dụng 1 chạm | Quay lui + MRV + forward checking + **nhánh-và-cận** | 8 HP × 6 lớp: 1,7 s → 62 ms; 400 bài ngẫu nhiên khớp vét cạn |
| ⏳ | **Danh sách chờ khi lớp đầy** — có người hủy là người đầu hàng được đăng ký tự động + thông báo | "Chuyển chỗ" thay vì trả chỗ + không cho chen hàng | 10 hủy song song + 5 người ngoài bấm liên tục → đúng 10 người đầu hàng, 0 người chen |
| 🎬 | **Hướng dẫn sử dụng có video quay TỰ ĐỘNG** (Giai đoạn 8) — `/huong-dan`: 9 chức năng × video + bước bấm-để-tua; trang chủ "Xem nhanh cách dùng"; gợi ý chỉ vào nút cần bấm khi mở 4 màn chính lần đầu | Kịch bản Playwright quay trên bản build (`npm run guide:record`), mốc bước sinh từ kịch bản → video luôn khớp giao diện; trình phát tự viết (tự phát khi ≥ 50% hiện, dừng khi rời trang — `<Activity>`, tôn trọng giảm chuyển động, không JS vẫn xem) | 15 video ≈ 5 MB; E2E `guide.spec` + `hints.spec`; 6 đột biến bị bắt |
| 🤖 | **Trợ lý AI cho sinh viên** (Giai đoạn 10) — hỏi "còn thiếu bao nhiêu tín chỉ", "lịch tuần sau", "**vì sao chưa đăng ký được lớp X**"; chữ chảy dần, thẻ "Dữ liệu đã dùng" dẫn về trang gốc, lịch sử 180 ngày, 👍/👎; trang riêng + nút nổi mini-chat | Google Gemini (gói miễn phí) gọi **7 công cụ CHỈ ĐỌC** trên dữ liệu của CHÍNH SV (không tham số định danh — chống tiêm lệnh đổi đối tượng); "vì sao" trả ĐÚNG (mã, câu) của bộ luật đăng ký; số liệu do code tính; lọc câu trả lời 2 lớp (ảnh/liên kết ngoài/SĐT/email); hạn mức theo LƯỢT GỌI model; Dừng = lưu "đã dừng" + nhả khóa ngay | Bộ câu vàng 20 câu với model thật (`docs/danh-gia-tro-ly.md`); 13 kịch bản ≡ `register_class`; 0 lệnh ghi; ngắt kết nối thật; ~30 đột biến bị bắt |
| 🎲 | **Đăng ký theo nguyện vọng — bốc thăm công khai, ai cũng tự kiểm được** (Giai đoạn 12) — SV xếp học phần theo thứ tự ưu tiên + lớp chấp nhận + sở thích lịch; khi đóng, hệ thống bốc thăm thứ tự rồi lần lượt xếp cho từng người **gói lớp tốt nhất còn chỗ**; SV tải **tệp biên nhận** lúc nộp và **tự kiểm 6 bước** trên trình duyệt | Độc tài tuần tự ngẫu nhiên có nhóm ưu tiên (RSD) + nhánh-và-cận chọn lớp; bốc thăm kiểm chứng được kiểu **RFC 3797** (mã cam kết công bố trước, dấu vân tay danh sách, số ngẫu nhiên công cộng **drand**, mã lượt băm từ biên nhận có nonce); **giữ chỗ cùng transaction** với kết quả, ghi theo lô qua chính lõi đăng ký, 1 người ghi; "thế giới đóng" chặn chen bằng đăng ký thẳng | Oracle vét cạn (~2.300 lượt SV) + không lợi khi khai gian (T3) + Pareto (T4) + tất định (PYTHONHASHSEED); TS ≡ Python trên vector chung; ma trận sự cố khi ghi; ~45 đột biến bị bắt; review độc lập tìm ra 1 lỗi vượt sĩ số → đã sửa + test chen đúng điểm |
| 📱 | **Giao diện v4** (làm mới sau góp ý của người dùng thật) — nền xám lạnh + thẻ trắng bo 20px, sidebar tối, **dải chào** đầu trang tổng quan của cả 3 vai trò (lời chào + số liệu chính), **1 nút chính mỗi màn**; đăng ký học phần **chia đôi màn hình**; hiệu ứng CSS thuần **tự dừng trong ≤ 5 giây** | Tương phản WCAG AA đo bằng unit test — kể cả chữ trên **lớp bán trong suốt chồng nhau** (hàm `blend`) và vùng tối (lớp `.inverse`); hiệu ứng hữu hạn kiểm bằng test đọc CSS + E2E `getAnimations()`; bản in luôn màu sáng; ảnh v2/v3/v4 ở `docs/anh-giao-dien/` | `docs/DESIGN.md` mục 0 |

| 🔐 | **Vòng đời mật khẩu + quyền dữ liệu** (Giai đoạn 11) — mật khẩu ban đầu chỉ để vào lần đầu, **quên mật khẩu bằng mã 1 lần qua mail**, tải toàn bộ dữ liệu của mình | 1 hàm ghi mật khẩu duy nhất (transaction + compare-and-set), phiên mang phiên bản mật khẩu, giới hạn sai **cộng dồn** giữ lượt nguyên tử; mọi nhánh cùng dãy lệnh DB để không dò được tài khoản | Kịch bản dò mật khẩu ban đầu ~18 giờ → tối đa 10 lần đoán; 70 đột biến bị bắt; tắt JavaScript vẫn làm được cả luồng |

## Tính năng theo vai trò

| Vai trò | Chức năng chính |
|---|---|
| **Khách** (không đăng nhập) | Trang chủ, thông báo theo chuyên mục (tìm/lọc, nhãn "Mới"), CTĐT nhóm theo 8 khối ngành + CTĐT dạng cây có liên kết học phần tiên quyết, khoa/viện; ảnh trường có **ghi nguồn** (chân trang + mục Nguồn ảnh ở trang Giới thiệu); văn bản quy định, **hướng dẫn sử dụng có video** (3 vai trò + câu hỏi thường gặp), "Bên trong một lượt đăng ký" ở trang Giới thiệu; **xin phép dùng cookie** (banner lần đầu: Chấp nhận tất cả / Chỉ dùng thiết yếu / Tùy chỉnh — từ chối dễ như chấp nhận, rút lại bất cứ lúc nào) + trang **Quyền riêng tư & cookie** (bảng sinh từ danh mục đo thật + "Máy chủ lưu gì") |
| **Sinh viên** | Đăng ký/hủy học phần với **xem trước vi phạm** (trùng lịch, tiên quyết, tín chỉ, lớp đầy) + xem trước TKB + đếm ngược đợt; **xếp TKB tự động**; **danh sách chờ**; **bản đồ tuyến CTĐT + dự kiến tốt nghiệp**; thời khóa biểu tuần (desktop) / theo ngày (điện thoại); **xuất lịch .ics** (Google Calendar/điện thoại) + in TKB; bảng điểm, GPA hệ 4/hệ 10; tiến độ CTĐT; **thông báo cá nhân** (chuông); đổi mật khẩu; **tải dữ liệu của tôi** (JSON); **Trợ lý AI** (hỏi đáp về tín chỉ, lịch học, đợt đăng ký, vì sao chưa đăng ký được — chỉ xem, không đăng ký thay; đồng ý trước khi dùng, xóa lịch sử bất cứ lúc nào); **học phí tạm tính** ngay khi chọn lớp + **phiếu báo học phí** in được (hạn nộp, còn phải nộp) + **thanh toán qua VNPay (môi trường thử nghiệm)**, kết quả ghi nhận theo chữ ký của VNPay, lịch sử giao dịch |
| **Giảng viên** | Lớp được phân công, danh sách SV, nhập điểm (tính điểm tổng kết ngay, khóa điểm → SV nhận thông báo), **xuất danh sách lớp CSV**, lịch dạy + .ics |
| **Phòng Đào tạo** | Bảng điều khiển số liệu; quản lý học kỳ, học phần (chặn chu trình tiên quyết), lớp học phần (chặn trùng giờ giảng viên/phòng), đợt đăng ký (theo khóa/ngành), tin tức, người dùng (cấp tài khoản với **mật khẩu ban đầu hiển thị 1 lần, bắt đổi lần đầu**; email trường cấp + ngày sinh; đặt lại mật khẩu), khoa–ngành; nhật ký hệ thống; **đồng bộ sĩ số**; xuất CSV mọi lớp; **hủy lớp học phần** (kèm lý do, gõ mã lớp xác nhận) + **hủy hàng loạt lớp dưới sĩ số tối thiểu** sau khi đợt đăng ký đóng — SV nhận thông báo kèm lớp thay thế còn chỗ; **đơn giá tín chỉ + hạn nộp học phí** của học kỳ; **công nợ học phí** theo học kỳ (lọc còn nợ/đủ/thừa/cần đối soát, tìm, tải CSV), **đánh dấu đã hoàn** phần nộp thừa (về đúng nguồn đã trả) |

## Kiến trúc

Hai dịch vụ trong 1 repo: **frontend Next.js** (giao diện, không kết nối DB) và **backend Python FastAPI** (`backend/` —
mọi nghiệp vụ, luật, transaction, phiên đăng nhập). Đổi backend từ TypeScript sang Python ở Giai đoạn 6 (11–12/11/2026)
theo kiểu "strangler": giữ nguyên giao diện, thay ruột từng service, chứng minh bằng golden master + kiểm thử đối chiếu.

```mermaid
flowchart LR
  B[Trình duyệt] --> P["proxy.ts<br/>(kiểm cookie — lạc quan)"]
  P --> PG["page.tsx<br/>requirePageUser() DÒNG ĐẦU"]
  B -- Server Action --> A["server/actions<br/>requireRole() → Zod"]
  PG --> F
  A --> F["server/services<br/>(facade gọi API)"]
  F -- "HTTP nội bộ: cookie phiên<br/>+ X-Internal-Key (ghi)" --> API["FastAPI<br/>require_role · Pydantic"]
  API --> SV["services (Python)<br/>nghiệp vụ, transaction"]
  SV --> R["rules<br/>(6 luật — hàm thuần)"]
  SV --> DB[("MongoDB Atlas<br/>replica set")]
  UI["Màn hình đăng ký"] -. "xem trước: CÙNG luật bản TS<br/>(đối chiếu 100% với Python)" .-> RT["src/server/rules"]
```

- **Phân quyền nhiều tầng.** `proxy.ts` chỉ kiểm cookie (lạc quan). Mọi page/Server Action gọi `requirePageUser`/`requireRole` (phiên thật từ backend). Backend kiểm lại `require_role` ở MỌI endpoint (bài rà tự động `tests/test_rbac_sweep.py`) + phân quyền theo đối tượng (lớp GV khác → 404).
- **Ghi chỉ qua Next.** FastAPI chặn mọi yêu cầu ghi thiếu `X-Internal-Key` (chỉ server Next có) → CSRF vẫn do Server Action chặn; trình duyệt chỉ chạm được `/api/py/health`.
- **Luật chạy 2 nơi, 1 nguồn chân lý.** Python quyết định; bản TS chạy ở trình duyệt để xem trước vi phạm. Bộ đối chiếu sinh từ chính code TS (~3.100 ca) bắt bản Python cho kết quả giống hệt, tới từng câu thông báo.
- **Next.js 16 `cacheComponents`.** Trang công khai dùng `'use cache'` + `cacheTag` (PĐT sửa → `updateTag` hết hạn ngay). Trang khu vực là Partial Prerender: khung tĩnh hiện ngay, nội dung stream theo phiên.

### Luồng đăng ký học phần (phần lõi)

```mermaid
sequenceDiagram
  participant SV as Sinh viên
  participant A as registerClassAction
  participant S as enrollment_service (FastAPI)
  participant DB as MongoDB
  SV->>A: classSectionId
  A->>A: requireRole("student") + Zod
  A->>S: POST /me/enrollments
  S->>S: Luật 1 (đợt mở, đúng khóa/ngành) + chạy thử luật 2–6 → vi phạm thì dừng sớm
  S->>DB: GIỮ CHỖ — findOneAndUpdate {$expr: enrolledCount < capacity} $inc +1 (nguyên tử, ngoài transaction)
  alt hết chỗ
    S-->>SV: CLASS_FULL
  end
  S->>DB: BẮT ĐẦU transaction
  S->>DB: $inc Student.enrollmentRevision (khóa theo SV → chống write skew)
  S->>DB: đọc lại trạng thái lớp + các lớp đã đăng ký
  S->>S: Luật 2–5 trên dữ liệu mới nhất (luật 6 đã đạt nhờ giữ chỗ)
  S->>DB: tạo Enrollment (unique index chặn trùng) + ghi AuditLog
  S->>DB: COMMIT
  alt transaction không thành
    S->>DB: TRẢ CHỖ $inc −1 (điều kiện > 0)
  end
  S-->>SV: { ok, data } | { ok:false, code, message }
```

Bất biến: `count(Enrollment) ≤ enrolledCount ≤ capacity` ở mọi thời điểm. Vì sao giữ chỗ nằm ngoài transaction: test tải cho thấy khi hàng trăm SV tranh 1 lớp, transaction ghi cùng 1 document bị hủy vì WriteConflict liên tục (200 SV/50 chỗ: 135 s → còn 18 s sau khi đổi; `docs/kiem-thu-tai.md` mục 6). Sự cố giữa chừng chỉ làm thừa chỗ → nút "Đồng bộ sĩ số" của Phòng Đào tạo.

Các luật: (1) thời gian đợt, (2) tiên quyết đạt, (3) không trùng lịch theo thứ/tiết/tuần, (4) tín chỉ trong [min, max], (5) không trùng học phần, (6) không vượt sĩ số, (7) mọi thao tác ghi AuditLog. Chi tiết: `CLAUDE.md` mục 6.

## Cài đặt

Yêu cầu: Node.js 24, Python 3.13 + [`uv`](https://docs.astral.sh/uv/), MongoDB Atlas (bắt buộc replica set để dùng transaction), Microsoft Edge (để chạy E2E).

```bash
npm install
uv sync --directory backend  # cài gói Python của backend
cp .env.example .env.local   # điền MONGODB_URI, INTERNAL_API_KEY (+ AI_PROVIDER, GEMINI_API_KEY nếu dùng Trợ lý AI)
npm run db:check             # kiểm tra kết nối + replica set
npm run seed                 # XÓA SẠCH rồi nạp dữ liệu demo (~30 giây, kết quả cố định)
npm run dev                  # Next http://localhost:3000 + FastAPI :8000
```

**Trợ lý AI** (tùy chọn): `AI_PROVIDER=off` (mặc định, tắt) · `fake` (AI giả kịch bản sẵn — không cần khóa, không ra mạng; E2E dùng chế độ này) · `gemini` (cần `GEMINI_API_KEY` tạo ở Google AI Studio). Trần: `AI_USER_PER_MINUTE`/`AI_USER_PER_DAY` (số câu/SV), `AI_GLOBAL_CALLS_PER_MINUTE`/`AI_GLOBAL_CALLS_PER_DAY` (số LƯỢT GỌI model toàn hệ thống = 80% hạn mức thật của project Google). ⚠ Gói miễn phí: Google dùng nội dung để cải thiện sản phẩm, người duyệt có thể đọc — chỉ dùng dữ liệu demo. Đánh giá với model thật: `AI_PROVIDER=gemini npm run assistant:eval -- --limit 20`.

## Tài khoản demo

Mật khẩu chung: **`LoTrinh@2026`** (nguồn: `src/lib/demo-accounts.ts`)

| Vai trò | Tên đăng nhập | Ghi chú |
|---|---|---|
| Sinh viên | `2451010001` | Khóa 2024, Kỹ thuật phần mềm — đang ở học kỳ 6, chưa đăng ký lớp nào |
| Giảng viên | `gv001` | Khoa Công nghệ thông tin |
| Phòng Đào tạo | `phongdaotao` | Quản trị |

Mọi sinh viên khác có mã dạng `YY51NNxxxx` (YY = khóa, NN = 01 KTPM / 02 CNTT), ví dụ `2351020015`, cùng mật khẩu trên.

**Dữ liệu seed:**
- 304 sinh viên (khóa 2023–2026), 20 giảng viên, 58 học phần, 8 học kỳ.
- ~7.300 điểm; 66 lớp học phần của HK2 2026–2027; ~960 lượt đăng ký sẵn, tất cả đều đi qua 6 luật đăng ký.
- 1 đợt đăng ký đang mở đến 31/12/2026.
- Tình huống demo có sẵn: lớp `SE3005-01` sắp đầy, `SE3006-01` đã đầy.

**Kịch bản demo 5 phút:**
1. Đăng nhập `2451010001` → **Đăng ký học phần** → chọn `SE3006-01` để thấy cảnh báo lớp đầy, chọn 2 lớp trùng giờ để thấy cảnh báo trùng lịch.
2. Gửi → xem **Thời khóa biểu**.
3. Đăng nhập `gv001` → nhập điểm một lớp.
4. Đăng nhập `phongdaotao` → **Bảng điều khiển** + **Nhật ký** thấy đúng thao tác vừa làm.

**Kịch bản bảo vệ — đăng ký theo nguyện vọng** (cần `LOTTERY_KEY` trong `.env.local`; `PUBLIC_RANDOMNESS=drand` hoặc `off` nếu không có mạng):
1. `npm run demo:nguyen-vong` — mở đợt nguyện vọng cho khóa 2024 ngành KTPM (10 SV đã nộp sẵn; SV demo tự nộp), dời đợt đăng ký trực tiếp trùng đối tượng ra sau (thế giới đóng).
2. Đăng nhập `2451010001` → **Nguyện vọng** → thêm học phần, ↑ ↓ xếp thứ tự, chọn lớp chấp nhận + sở thích → **Lưu nguyện vọng** → **Tải biên nhận (.json)**.
3. `npm run demo:nguyen-vong:dong` — đóng đợt ngay (thay vì chờ tới giờ đóng).
4. Đăng nhập `phongdaotao` → **Đợt nguyện vọng** → đợt vừa đóng → **Chạy thử** → **Chốt danh sách** → (chờ vòng drand ≈ 30 s) **Phân bổ chính thức** → **Ghi kết quả** → **Kiểm toán** (6 ✓) · **Tải CSV**.
5. Quay lại SV → **Nguyện vọng**: lượt bốc thăm, lớp được xếp / lý do + chỗ còn tại lượt → **Tự kiểm tra bốc thăm** bằng tệp đã tải (6 ✓).
6. `npm run demo:nguyen-vong:reset` — hoàn tác: hủy các lớp đã ghi (qua đường hủy của lõi), trả chỗ, trả ngày đợt trực tiếp.

**Kịch bản bảo vệ — chốt lớp cuối đợt (hủy lớp)** (~3 phút, DB `dkhp`; làm SAU khi đã `demo:nguyen-vong:reset` — 2 kịch bản cùng dời đợt đăng ký):
1. Đăng nhập `phongdaotao` → **Bảng điều khiển** → thẻ "Lớp dưới ngưỡng mở lớp" → **Xem và hủy lớp** (đợt đang mở → nút hủy tắt + câu giải thích: đúng quy trình).
2. `npm run demo:huy-lop` — đóng đợt đăng ký từ 6 phút trước; in danh sách lớp dưới tối thiểu + 1 mã SV mẫu mỗi lớp. (Thẻ "Lịch đăng ký" ở trang chủ có thể còn ghi "đang mở" vài phút do bộ nhớ đệm.)
3. Lọc **Dưới tối thiểu** → **Hủy lớp dưới tối thiểu…** → chọn lớp của 1–2 học phần (chọn cả `IS2001-01` + `IS2001-02` để thấy cảnh báo "nên giữ 1 lớp") → gõ số lớp → chạy 2 pha → bảng kết quả.
4. Hủy 1 lớp ĐỦ sĩ số với lý do "Giảng viên không thể giảng dạy", gõ mã lớp để xác nhận.
5. Đăng nhập 1 SV mẫu (mật khẩu mẫu) → chuông: "Lớp … đã bị hủy" + lớp thay thế còn chỗ; thời khóa biểu không còn lớp đó.
6. Xong: `npm run demo:huy-lop:reset` (trả ngày đợt) + `npm run seed` (lớp đã hủy không mở lại được — giữ làm hồ sơ).

## Kiểm thử

| Tầng | Công cụ | Số lượng | Lệnh |
|---|---|---|---|
| Backend: nghiệp vụ + DB thật + HTTP (lõi đăng ký, đồng thời, danh sách chờ, quản trị, điểm, đăng nhập, phân quyền mọi route, Trợ lý AI với AI giả: hạn mức, công cụ chỉ đọc, ngắt kết nối thật, lọc câu trả lời; vòng đời mật khẩu + mail giả; đợt nguyện vọng: bốc thăm RFC 3797, gói lớp tốt nhất so với oracle vét cạn, giữ chỗ + ghi theo lô) | pytest | **~4.700** (gồm ~3.830 ca đối chiếu luật TS ↔ Python) | `npm run be:check` |
| Golden master (đầu ra 57 hàm đọc bản Python = bản TS cũ) + dấu vân tay dữ liệu seed | pytest | **59** | `npm run golden:verify` |
| Unit TS (luật xem trước, GPA, parse, crawl, iCalendar, CSV, lộ trình tốt nghiệp, xếp TKB, tuyến – ga, tương phản màu, hợp đồng video hướng dẫn, quét `requirePageUser` mọi trang khu vực, đồng ý cookie + danh mục lưu trữ + quét tĩnh tệp chạm lưu trữ, script sáng/tối đầu trang, Trợ lý AI: đọc luồng NDJSON, lọc câu trả lời dùng chung bộ ca với Python, store theo người dùng; icon + manifest, bộ env kiểm thử, quên mật khẩu; nguyện vọng: JSON chuẩn tắc + tự kiểm bốc thăm ≡ vector Python, vòng ghi theo lô; slide trang chủ) | Vitest | **675** | `npm run test` |
| HTTP qua Next (phân quyền proxy/page, bảo mật OWASP) | script tsx | guard **27**, security **36** | `npm run db:check-guard` · `db:check-security` |
| E2E trình duyệt thật (desktop + điện thoại) | Playwright + Microsoft Edge | **248** (luồng chính, ~40 trang rà khả năng truy cập, giao diện v3, hướng dẫn có video, gợi ý lần đầu, banner cookie + hợp đồng cookie + sáng/tối 2 tab, tắt JavaScript, Trợ lý AI với AI giả: chữ chảy dần, Dừng, bị tiêm lệnh, nút nổi; đăng nhập lần đầu, quên mật khẩu với mail giả, tải dữ liệu, cài như ứng dụng; đợt nguyện vọng trọn vòng: SV nộp → PĐT phân bổ → SV tự kiểm bằng tệp biên nhận; slide trang chủ); chạy trên bản build (`next start`) | `npm run test:e2e` · `npm run test:e2e:ui` |
| Tải / đồng thời | k6 v2.3 | 200 SV ảo | `npm run load:*` — xem `docs/kiem-thu-tai.md` |

Kết quả nổi bật:
- **Tranh chấp chỗ cuối:** 20 request tranh 5 chỗ → đúng 5 thành công; 200 SV tranh 50 chỗ qua k6 → không bao giờ vượt sĩ số; sĩ số = số Enrollment = số AuditLog.
- **Mutation test:** cố ý tắt từng bảo đảm (`$expr` sĩ số, khóa theo sinh viên, công bằng hàng chờ, điều kiện giảm sĩ số, "lớp yên 5 phút", lọc theo giảng viên — IDOR, `require_role` 1 route, làm tròn kiểu JS trong seed…) → lần nào kiểm thử cũng báo lỗi.
- **Kiểm thử tải** phát hiện điểm nghẽn "hot document" khi hàng trăm SV tranh 1 lớp → đổi thiết kế "giữ chỗ trước, transaction sau" (T3.07) — `docs/kiem-thu-tai.md`.
- **Đổi backend có bằng chứng:** golden master, đối chiếu luật, dấu vân tay seed (14 collection khớp từng bản ghi với seed TS cũ; 16/11 sửa có chủ đích 4 lớp đổi giảng viên cho hết trùng giờ — 13/14 vẫn khớp), E2E.
- **Hợp đồng cookie:** 1 danh mục lưu trữ sinh trang Quyền riêng tư, danh sách khóa xóa khi từ chối, và bài E2E so với trình duyệt thật (tên cookie ∪ khóa = đúng danh mục, hạn ≈ 7 ngày); phát hiện `next-themes` ghi lại khóa khi tab khác xóa → thay bằng bộ sáng/tối tự viết.
- **Vòng đời mật khẩu:** 20 lượt đoán song song vẫn chỉ 10 lần được tính; vô hiệu × đặt lại chạy xen ở 13 độ lệch không bao giờ ra trạng thái sai; xin mã cho tài khoản thật / không có / không mail: cùng dãy lệnh DB, cùng chữ; 30 yêu cầu song song → đúng 3 thư; cổng trên bản build tìm ra trang trắng khi tắt JavaScript mà bản dev không thấy.
- **Bảo mật:** bảng OWASP Top 10 có bằng chứng; CSRF Server Action, XSS lưu trữ, IDOR, CSV injection, rate limit — `docs/kiem-thu-bao-mat.md`.

## Lệnh

| Lệnh | Việc |
|---|---|
| `npm run dev` · `npm run dev:web` · `npm run be:dev` | Next + FastAPI · chỉ Next · chỉ FastAPI |
| `npm run build` · `npm run start` | Build production (cần backend chạy — trang công khai dựng sẵn từ API) · chạy bản build |
| `npm run lint` · `npm run typecheck` · `npm run format` | ESLint · TypeScript (`next typegen` + `tsc`) · Prettier |
| `npm run be:check` · `npm run golden:verify` · `npm run parity` | ruff + pyright + pytest · seed + golden · sinh lại bộ đối chiếu luật từ TS |
| `npm run seed` · `npm run db:check` | Xóa sạch + nạp dữ liệu demo (Python) · kiểm tra kết nối DB |
| `npm run db:check-*` | Kiểm thử theo nhóm (pytest) — `-guard`, `-security` là HTTP, cần 2 server (Next :3100 + API :8000); `-security` chạy CUỐI |
| `npm run test:e2e` | E2E trên Edge (tự bật 2 server nếu chưa chạy; dừng ngay nếu backend đang nối Gemini / mail thật) |
| `node scripts/e2e-on-build.mjs [--guard] [--security] [spec]` | Cổng E2E trên BẢN BUILD (tự build + bật/tắt server với AI, mail giả) |
| `npm run load:prepare` → `start:load` → `load:race` / `load:mixed` → `load:verify` → `load:cleanup` | Kiểm thử tải k6 (cần `npm run build`; k6 bản zip trong `.tools/k6/`) |
| `npm run crawl` | Thu thập lại dữ liệu công khai (dùng cache; `--refresh` chỉ khi thật cần) |
| `npm run guide:record [-- --grep <take>] [--no-build]` | Quay lại video hướng dẫn (`public/media/huong-dan/`, ~5 phút cả bộ). Script bọc: chặn DB ≠ `dkhp` / backend trỏ DB khác, **seed trước + sau** (mất dữ liệu đang test tay) |

## Cấu trúc thư mục

```
src/                         # FRONTEND Next.js — không kết nối DB
├── app/                     # (public)/, (auth)/dang-nhap/, sinh-vien/ · giang-vien/ · quan-tri/ (page gọi requirePageUser() dòng đầu)
├── components/{ui,features}/
├── server/
│   ├── actions/             # Server Actions — requireRole → Zod → service
│   ├── services/            # facade gọi API (giữ tên hàm/kiểu)
│   └── rules/               # 6 luật — bản xem trước ở trình duyệt
├── lib/                     # api/server.ts (gọi backend), auth-guard, datetime (giờ VN), grading, csv, ics…
└── validations/             # Zod
backend/                     # BACKEND FastAPI (Python 3.13)
├── app/{api,services,rules,domain,schemas,repositories}/
├── app/seed/                # seed dữ liệu demo + dấu vân tay dữ liệu
├── app/scripts/             # test tải k6, công cụ dữ liệu cho script HTTP
└── tests/                   # pytest
data/ntt/                    # dữ liệu công khai của trường (JSON) + CTĐT mô phỏng
scripts/                     # crawl, check-guard/security (HTTP), sinh bộ đối chiếu luật, load/k6.mjs
tests/{unit,e2e,load}/
docs/                        # ROADMAP, DESIGN, khảo sát, kiểm thử tải/bảo mật, sơ đồ, triển khai, ghi chú báo cáo
```

## Công nghệ

**Frontend:** Next.js 16.4 (App Router, `cacheComponents`) · TypeScript strict · Zod · Tailwind CSS v4 + shadcn/ui (Base UI) · React Hook Form · Vitest · Playwright.
**Backend:** Python 3.13 · FastAPI · PyMongo Async · Pydantic · pytest · ruff · pyright · uv. **DB:** MongoDB Atlas. **Tải:** k6.

Tài liệu dự án: `docs/ROADMAP.md`, `docs/DESIGN.md`, `docs/so-do/so-do-he-thong.md` (ERD, use case, tuần tự, triển khai), `docs/kiem-thu-tai.md`, `docs/kiem-thu-bao-mat.md`, `docs/thuc-nghiem-phan-bo.md`, `docs/danh-gia-tro-ly.md`, `docs/trien-khai.md` (deploy 2 dịch vụ lên Vercel + Atlas).
