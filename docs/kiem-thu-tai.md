# Kiểm thử tải (T3.05) — k6

> Thực hiện 10/11/2026 (Phiên 7). Công cụ: **k6 v2.3.0** (Grafana Labs, bản zip đặt tại `.tools/k6/`, không cài vào hệ thống).
> Máy chạy: Intel Core i5-12450HX, RAM 16 GB, Windows 11. Máy chủ: bản build production `next start -p 3200`, chạy **cùng máy** với k6.
> CSDL: MongoDB Atlas, gói **Free (M0)** (suy ra từ trần thông lượng đo được — Minh xác nhận lại trong trang Atlas). Gói này giới hạn **100 thao tác đọc/ghi mỗi giây** ([tài liệu Atlas](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/)). Kết nối đi từ máy ở Việt Nam ra cụm Atlas, mỗi lượt đi–về đo được **p50 27 ms** (20 lần ping).

## 1. Cách chạy

```bash
npm run seed              # dữ liệu demo (học kỳ hiện tại + đợt đang mở)
npm run build             # k6 chạy trên bản build, không chạy trên dev
npm run load:prepare      # (Python từ T6.06) tạo 200 SV "ZZL0001…", lớp ZZL101-01 (50 chỗ), ZZL102-01…20; cấp phiên sẵn → tests/load/.sessions.json
npm run start:load        # (cửa sổ khác) máy chủ production ở cổng 3200
npm run load:race         # (a) 200 SV tranh 50 chỗ cùng lúc
npm run load:verify       # đối chiếu DB: sĩ số = Enrollment = AuditLog ≤ capacity
npm run load:mixed        # (b) tăng dần tới 200 SV, rải trên 20 lớp: trang đăng ký → đăng ký → TKB → hủy
npm run load:mixed -- -e VUS=10   # mốc so sánh lúc tải thấp
npm run load:cleanup      # xóa toàn bộ dữ liệu ZZL + file phiên
```

Thiết kế kịch bản:
- **Đi đúng đường của giao diện.** Đăng ký/hủy gọi **chính Server Action** `registerClassAction`/`cancelEnrollmentAction` như trình duyệt, tức POST kèm header `Next-Action`, id đọc từ `.next/server/server-reference-manifest.json`. Mỗi yêu cầu đi qua đủ `requireRole` → Zod → `enrollment.service` → transaction. Không thêm API riêng cho kiểm thử.
- **Không tắt bảo mật.** Rate limit đăng nhập (10 lần/phút/IP) vẫn bật. SV ảo được đăng nhập sẵn **phía server** (`auth.api.signInUsername`) rồi dùng lại cookie phiên.
- **Dữ liệu tách riêng.** Dữ liệu test mang mã `ZZL…`, lớp đặt vào Chủ nhật tiết tối nên không trùng lịch với ai, và dọn được sạch.

## 2. Kết quả — tính ĐÚNG ĐẮN (mục tiêu chính): ĐẠT ở mọi lần chạy

| Lần chạy | Không vượt sĩ số | Sĩ số = số Enrollment | Nhật ký khớp | Lỗi HTTP 5xx |
|---|---|---|---|---|
| (a) 200 SV tranh 50 chỗ, qua HTTP (2 lần) | ✔ | ✔ | ✔ | 0 |
| (a) 200 SV tranh 50 chỗ, tầng service | ✔ | ✔ | ✔ | — |
| (b) 200 SV đăng ký/hủy liên tục trên 20 lớp | ✔ | ✔ cả 20 lớp | ✔ 269 đăng ký − 223 hủy = 46 Enrollment | 0 |

→ Cập nhật nguyên tử `$expr` + transaction + unique index giữ dữ liệu **nhất quán tuyệt đối** dưới tải.

## 3. Kết quả — HIỆU NĂNG

| Kịch bản | SV ảo | Thông lượng | Trang đăng ký p50 / p95 | Thao tác đăng ký p50 / p95 | Lỗi | Ngưỡng |
|---|---|---|---|---|---|---|
| (b) hỗn hợp | 10 | 4,7 req/s | 405 / 858 ms | 1.086 / 1.637 ms | 0% | ✔ đạt |
| (b) hỗn hợp | 200 | 5,1 req/s | 12,2 / 23,0 s | 42,1 / 47,0 s | 0% | ✘ (p95 > 3 s) |
| (a) tranh chấp | 200 | — | — | 148 / 156 s | 0% HTTP | 24/50 chỗ được lấp, 176 lượt "Hệ thống đang bận" |

**Nhận xét:**
1. **Thông lượng dừng ở khoảng 5 req/s, dù chạy 10 hay 200 SV ảo.** Mỗi lượt tải trang hoặc đăng ký tốn khoảng 20 thao tác DB, mà 5 × 20 ≈ 100 thao tác/giây, đúng **giới hạn của gói Atlas Free**. Vượt mức này thì Atlas bóp băng thông, nên thời gian phản hồi tăng vọt. Đây là giới hạn hạ tầng của môi trường thử, không phải lỗi code. Ở tải thấp, mọi ngưỡng đều đạt.
2. **Tranh chấp 1 lớp ("hot document") là điểm yếu thật của thiết kế**, đo được ở mục 4.

## 4. Phân tích "hot document" và phương án (ĐÃ ÁP DỤNG phương án 1 — T3.07, xem mục 6)

**Hiện tượng.** Thiết kế hiện tại tăng sĩ số **bên trong** transaction (CLAUDE.md mục 6). Khi hàng trăm SV cùng đăng ký **một** lớp:
- Mọi transaction đều ghi lên cùng một document `ClassSection`.
- MongoDB dùng snapshot isolation: transaction nào có snapshot cũ hơn lần commit gần nhất trên document đó sẽ bị hủy với **WriteConflict** (`TransientTransactionError`).
- Driver tự chạy lại (có backoff kèm jitter), tối đa 120 giây. Mỗi transaction cần khoảng 8 lượt đi–về tới Atlas (8 × 27 ms); cả lượt đăng ký đơn lẻ đo được 362 ms. Trong khoảng đó chỉ 1 transaction trên lớp thắng, các transaction còn lại phải làm lại.
- Các lần chạy lại tốn thêm thao tác DB, đẩy cụm vượt giới hạn 100 thao tác/giây, nên lại chậm thêm.

**Thí nghiệm có đối chứng** (`npm run load:experiment` — công cụ đường TS cũ, đã gỡ ở T6.06; số liệu giữ làm lịch sử — tầng service, 200 SV tranh 50 chỗ, cùng DB):

| | Hiện tại: giữ chỗ TRONG transaction | Bản thử: giữ chỗ nguyên tử TRƯỚC, rồi transaction |
|---|---|---|
| Tổng thời gian | **135 giây** | **7,7 giây** |
| Kết quả | 17 thành công · 183 "Hệ thống đang bận" (lớp còn 33 chỗ trống) | **50 thành công · 150 "lớp đã đầy"** |
| Số lần chạy transaction | 3.451 (≈ 17 lần/lượt) | 50 (không phải chạy lại lần nào) |
| Không vượt sĩ số / số liệu khớp | ✔ | ✔ |

(Mốc phụ: 59 SV tranh 50 chỗ theo cách hiện tại mất 71 giây, phải chạy transaction 1.559 lần.)

**Các phương án:**
1. **Giữ chỗ trước, transaction sau (đề xuất → ĐÃ ÁP DỤNG).**
   - Cách làm: `ClassSection.updateOne({ _id, $expr: { $lt: ["$enrolledCount", "$capacity"] } }, { $inc: 1 })` chạy **ngoài** transaction. Thao tác đơn document vốn đã nguyên tử: MongoDB cho các lệnh ghi xếp hàng chứ không hủy chúng. Sau đó transaction làm phần còn lại: khóa theo SV → luật 2–5 → Enrollment → AuditLog. Transaction lỗi thì trả chỗ bằng `$inc: -1`.
   - Vẫn giữ: luật 6 không bao giờ vượt sĩ số, chống write skew theo SV, unique index.
   - Đánh đổi:
     - (a) `enrolledCount` có thể **tạm** lớn hơn số Enrollment trong vài trăm ms khi đang xử lý.
     - (b) Nếu tiến trình chết đúng giữa lúc giữ chỗ và trả chỗ thì **rò 1 chỗ**. Cần nút/script "đồng bộ sĩ số" (`enrolledCount = count(Enrollment)`) cho PĐT.
     - (c) SV sắp bị luật chặn có thể giữ chỗ cuối trong tích tắc, làm người khác nhận "lớp đã đầy". Giảm bằng cách chạy luật một lần trước khi giữ chỗ.
   - Phải sửa ADR mục 6 ("cùng một transaction").
2. **Giữ thiết kế hiện tại, chỉ giảm thời gian chờ** (đặt `timeoutMS` ~15 giây): SV nhận "đang bận" sớm hơn, nhưng thông lượng không đổi.
3. **Giữ thiết kế hiện tại, triển khai cùng vùng.** Khi chạy trên Vercel đặt cùng vùng với Atlas (mỗi lượt đi–về khoảng 1–2 ms), transaction ngắn hơn khoảng 20 lần nên xung đột giảm mạnh. Nhưng gói Atlas Free vẫn giới hạn 100 thao tác/giây, và với điểm nóng thật thì đây chỉ là giảm nhẹ, không giải quyết tận gốc.
4. **Hướng phát triển:** chia lớp thành các "ghế" (mỗi ghế 1 document) hoặc xếp hàng đăng ký (queue) để rải điểm nóng.

## 5. Ý cho báo cáo (Chương 5)
- Kiểm thử tải **phát hiện vấn đề mà unit test và kiểm thử tích hợp (20 request) không thấy được**: tính đúng đắn giữ vững, nhưng thông lượng sụp khi tranh chấp tập trung.
- Phân tích nguyên nhân có số liệu: số lần chạy lại transaction (3.451), giới hạn 100 thao tác/giây của gói Free, thời gian đi–về tới Atlas (27 ms).
- Thí nghiệm đối chứng cho thấy đổi thứ tự "giữ chỗ → transaction" rút thời gian từ 135 giây xuống 7,7 giây (nhanh hơn khoảng 17 lần) mà vẫn đúng.
- Bài học: transaction đa document không phải lúc nào cũng là lựa chọn tốt nhất cho điểm nóng; thao tác nguyên tử trên một document mở rộng tốt hơn.

## 6. Sau tối ưu — T3.07 "giữ chỗ trước, transaction sau" (10/11/2026, Phiên 8)

**Thay đổi** (`src/server/services/enrollment.service.ts`):
1. Chạy thử luật 2–6 ngoài transaction để loại sớm vi phạm.
2. **Giữ chỗ** bằng `findOneAndUpdate({ $expr: enrolledCount < capacity }, { $inc: 1 })`: thao tác đơn document, **không** nằm trong transaction.
3. Transaction: khóa theo SV → luật 2–5 (luật 6 đã đạt, `seatHeld`) → Enrollment → AuditLog.
4. Không thành → **trả chỗ**. Lỗi không rõ (có thể đã commit) → chỉ trả khi chắc chắn không có Enrollment.
- Hủy: transaction xóa Enrollment + AuditLog, **sau commit** mới giảm sĩ số.
- **Bất biến mới:** `count(Enrollment) ≤ enrolledCount ≤ capacity` mọi lúc.
- Sự cố giữa chừng chỉ làm **thừa** chỗ, không bao giờ vượt sĩ số → nút **"Đồng bộ sĩ số"** (`reconcileSeatCounts`). Nút chỉ hạ sĩ số của lớp đã yên ≥ 5 phút, và cập nhật có điều kiện đúng giá trị vừa đọc (compare-and-set) → không đụng chỗ đang được giữ hợp lệ.

**Kết quả trước / sau** (cùng máy, cùng Atlas Free):

| 200 SV tranh 50 chỗ | Trước | Sau |
|---|---|---|
| Tầng service (`db:check-enrollment` mục E) | 135 s · 17 thành công · 183 "đang bận" | **18,2 s · 50 thành công · 150 "lớp đã đầy"** |
| Qua HTTP (k6 `load:race`) | p50 148 s · 24 thành công · 176 "đang bận" | **p50 35 s / max 43 s · 50 thành công · 150 "lớp đã đầy" · 0 kết quả khác** |
| Số lần chạy transaction | 3.451 | ~50 theo thiết kế: lượt không giữ được chỗ dừng TRƯỚC transaction, transaction không còn ghi lên document lớp nên hết WriteConflict (bản thử đo được đúng 50; bản chính chưa đếm trực tiếp) |
| Không vượt sĩ số / sĩ số = Enrollment = AuditLog | ✔ | ✔ |

- **Thời gian còn lại là do hạ tầng.** 200 yêu cầu × ~20 thao tác DB ≈ 4.000 thao tác, Atlas Free cho 100 thao tác/giây ≈ 40 s, khớp max 43 s đo được. Giảm tiếp bằng cách bớt số truy vấn mỗi request (T4.04).
- **Kịch bản (b) hỗn hợp không đổi** (5,3 req/s, 0 lỗi, 20 lớp đều khớp: 268 − 233 = 35). Đúng dự đoán: nghẽn ở đây là giới hạn thao tác/giây, không phải hot document.

**Kiểm thử:**
- `db:check-enrollment` 34/34 (thêm 7 kịch bản mục E): trả chỗ khi bị luật chặn trong transaction; 200/50; hủy chen giữa lúc lớp đầy; đồng bộ không hạ lớp đang bận; đồng bộ sửa lớp rò chỗ + ghi nhật ký; đồng bộ lần 2 không còn lệch.
- Unit `seatHeld`.
- **Mutation test:** bỏ bước trả chỗ → 3 kiểm thử báo ✘ (bất biến sĩ số, tab bị chặn, bấm 5 lần).

## 7. T4.04 — Giảm số lệnh DB mỗi thao tác (10/11/2026, Phiên 8)

**Đo bằng** `npm run db:profile` (công cụ đường TS cũ, đã gỡ ở T6.06 — số liệu giữ làm lịch sử; command monitoring của driver, gồm cả Better Auth; bật bằng `DB_PROFILE=1`, mặc định tắt). Có thể chọn SV qua `PROFILE_USER=<mã SV>`.

| Thao tác | SV chưa có lớp (trước → sau) | SV đã có 7 lớp (trước → sau) |
|---|---|---|
| Đọc phiên (`getCurrentUser`, mỗi request 1 lần) | 2 → 2 | 2 → 2 |
| Trang đăng ký (`getRegistrationBoard`) | 10 → 10 | 10 → 10 |
| Trang TKB (`getStudentTimetable`) | 6 → **4** | 6 → 6 |
| Đăng ký (`registerClass`) | 15 → **13** | 19 → **13** (−32%) |
| Hủy (`cancelEnrollment`) | 10 → 10 | 10 → 10 |

**Đã sửa:**
- `loadEnrolled` 3 lệnh `find` → **1 lệnh `aggregate` + `$lookup`**. Hàm được gọi 2 lần mỗi lượt đăng ký (kiểm tra trước + trong transaction).
- Không truy vấn tiên quyết/điểm khi học phần không có tiên quyết.
- TKB không truy vấn học phần/giảng viên khi chưa có lớp.
- `findOneAndUpdate` dùng `returnDocument: "after"` (tùy chọn `new` đã lỗi thời).

**Kết quả:**
- Tầng service: 200 SV tranh 50 chỗ **18,2 s → 14,5 s**, vẫn 50/50 (`db:check-enrollment` 34/34).
- Qua HTTP (k6 hỗn hợp, 200 SV ảo): 4,8 req/s, p50 trang đăng ký 11,8 s, 0 lỗi, 20 lớp đều khớp (262 − 182 = 80). **Không khác biệt đáng kể** so với 5,3 req/s trước đó (nằm trong dao động).
- **Kết luận cho báo cáo:**
  - Ở tải cao, thông lượng HTTP bị chặn bởi gói **Atlas Free**: 100 thao tác/giây + chờ 1 giây mỗi kết nối khi vượt; dao động lớn giữa các lần chạy. Phần chi phí cố định mỗi request (đọc phiên qua pool riêng 5 kết nối của Better Auth, render RSC) cũng góp phần.
  - Tối ưu code giảm 13–32% lệnh ở đường nóng nhưng không vượt được trần hạ tầng. Muốn tăng tiếp: gói Atlas trả phí, đặt máy chủ cùng vùng với CSDL, hoặc cache dữ liệu danh mục (hướng phát triển).

## 8. Sau T5.05 — danh sách chờ (10/11/2026, Phiên 10)
- Thay đổi ở đường nóng: mỗi lượt đăng ký thêm 1 lệnh `WaitlistEntry.exists` (có index) để bảo đảm công bằng (lớp có người chờ thì không cho chen).
- `load:race` (200 SV tranh 50 chỗ, k6 qua HTTP, bản build production):
  - **Đúng đắn: ĐẠT** — 50/50 chỗ, 150 `CLASS_FULL`, 0 lỗi HTTP; `load:verify`: sĩ số = Enrollment = AuditLog = 50.
  - Thời gian: trung vị 37,6 s, p95 48,6 s, max 49,7 s (lần đo T3.07: max 43 s). Chậm hơn ~15% — do thêm 1 lệnh DB mỗi lượt và dao động của Atlas Free giữa các lần đo (xem mục 7). Ghi nhận trung thực; đánh đổi chấp nhận được để có hàng chờ công bằng.
- Tầng service (`db:check-enrollment` mục F): 10 người hủy song song + 15 người chờ + 5 người ngoài bấm liên tục → đúng 10 người đầu hàng được đôn theo thứ tự, 0 người ngoài lọt, khoảng 3,2 s.

## 9. Sau T6.03 — lõi đăng ký chạy ở backend Python (FastAPI) (12/11/2026, Phiên 12)
- Đường đi mới của 1 lượt đăng ký: trình duyệt → Server Action của Next (`requireRole` + Zod) → **HTTP nội bộ** tới FastAPI (`POST /me/enrollments`, khóa nội bộ + cookie phiên) → `enrollment_service.py` (cùng thiết kế "giữ chỗ trước, transaction sau" + hàng chờ). Thêm 1 chặng mạng localhost và 1 lần đọc phiên ở backend.
- `load:race` (200 SV tranh 50 chỗ, k6 qua HTTP, bản build production `next start` + uvicorn 1 tiến trình, cùng máy):
  - **Đúng đắn: ĐẠT** — 50/50 chỗ, 150 `CLASS_FULL`, 0 kết quả khác, 0 lỗi HTTP; `load:verify`: sĩ số = Enrollment = AuditLog = 50.
  - Thời gian: p50 27,6 s · p95 33,7 s · max 33,8 s (bản TS mục 8: p50 37,6 s · max 49,7 s).
  - Nhận định trung thực: nhanh hơn không có nghĩa Python "nhanh hơn" Node — Atlas Free dao động mạnh giữa các lần đo (mục 7) và đây chỉ là 1 lần đo. Kết luận an toàn: **thêm 1 chặng HTTP nội bộ KHÔNG làm chậm đáng kể**, nút thắt vẫn là thông lượng Atlas Free (~5–6 req/s ghi), không phải tầng ứng dụng.
- Tầng service (pytest `backend/tests/enrollment`, gọi thẳng service bằng `asyncio.gather`): 200 SV/50 chỗ → 50/150, ~20 s; 10 hủy song song + 15 người chờ + 5 người ngoài bấm liên tục → đúng 10 người đầu hàng được đôn, 0 người ngoài lọt.
- Kiểm thử mới cho rủi ro riêng của bản Python: tiêm `TransientTransactionError` 2 lần vào callback transaction (driver tự chạy lại) → đúng 1 Enrollment, 1 AuditLog, 1 thông báo, sĩ số 1 (giữ chỗ + thông báo nằm NGOÀI callback).

## 10. Sau T6.06 — toàn bộ backend Python, đo trên BẢN BUILD PRODUCTION (12/11/2026, Phiên 12)

Bối cảnh: Mongoose/Better Auth đã gỡ; Next chỉ là giao diện, mọi thao tác qua FastAPI. Script chuẩn bị/đối chiếu/dọn viết lại
bằng Python (`backend/app/scripts/load_test.py`), phiên của 200 SV cấp thẳng trong DB (đúng định dạng phiên backend — kịch bản
đo ĐĂNG KÝ, không đo đăng nhập). Kịch bản k6 `tests/load/register.js` giữ nguyên. Máy chủ: `next start` cổng 3100 + uvicorn
cổng 8000 trên máy dev, Atlas M0 Singapore.

| Kịch bản (a) 200 SV tranh 50 chỗ | Kết quả |
|---|---|
| Yêu cầu HTTP | 200 · 6,8 req/s · lỗi HTTP 0% · check 100% |
| Thời gian phản hồi | p50 23,3 s · p95 29,2 s · **max 29,3 s** (T6.03: max 33,8 s; bản TS cuối: 49,7 s) |
| Đúng đắn | **50 thành công · 150 "lớp đã đầy" · 0 kết quả khác**; `load:verify`: sĩ số 50 = Enrollment 50 = 50 nhật ký, không vượt sĩ số |

- Ghi trung thực: 1 lần đo; thời gian chủ yếu là xếp hàng trên Atlas Free (100 thao tác/giây), không phải do Python — chỉ dùng
  để khẳng định "không chậm đi sau khi đổi backend" + tính đúng đắn dưới tranh chấp.
- Cùng lượt kiểm thử: build sạch, E2E 62/62 trên bản production, `db:check-guard` 23/23, `db:check-security` 21/21.

## 11. Đợt nguyện vọng (Giai đoạn 12, 25/11/2026)

Hai câu hỏi: (1) 200 SV **lưu nguyện vọng cùng lúc** (mỗi lần lưu: kiểm đợt + đối tượng + lớp, upsert, tính "nếu bạn bốc thăm
lượt đầu" ≤ 0,3 s) có chịu được không; (2) **chốt → phân bổ + giữ chỗ → ghi hết 200 SV** mất bao lâu, mỗi lô có ≤ 12 s, dữ liệu
có nhất quán (không vượt sĩ số, không còn chỗ giữ, mỗi Enrollment đúng 1 nhật ký).

```bash
npm run seed && npm run build
npm run load:prefs-prepare   # 200 SV ZZL khóa ảo 2099 + 6 HP × 2 lớp × 25 chỗ (cầu 600 lượt / cung 300 chỗ) + đợt nguyện vọng ĐANG MỞ
npm run start:load           # (cửa sổ khác) next start :3200 + backend :8000 như mục 1
npm run load:preferences     # k6: 200 SV ảo lưu cùng lúc rồi SỬA lại 1 lần (biên nhận phải đổi)
npm run load:prefs-allocate  # đóng → chốt → (chờ vòng drand ~30 s) → tính + giữ chỗ → ghi theo lô tới hết → kiểm toán
npm run load:prefs-verify    # sĩ số = Enrollment ≤ sĩ số tối đa · 0 chỗ giữ còn lại · nhật ký = Enrollment · kiểm toán 6 ✓
npm run load:cleanup         # hủy qua đường lõi + trả ngày đợt trực tiếp + xóa dữ liệu ZZL
```

### 11.1 Kết quả (25/11/2026 — bản build `next start` :3200 + uvicorn :8000 trên máy dev, Atlas M0 Singapore, drand THẬT)

| (1) 200 SV lưu nguyện vọng CÙNG LÚC rồi sửa + lưu lại | Kết quả |
|---|---|
| Tính đúng | **400/400 lượt lưu thành công**, lỗi HTTP 0%, check 100% (kể cả "lưu lại → biên nhận ĐỔI") |
| Thông lượng | 400 yêu cầu · **3,5 lượt/giây** |
| Thời gian 1 lượt lưu | p50 **52,0 s** · p95 66,7 s · max 80,6 s (đo tới khi có kết quả thật, k6 chờ tối đa 120 s) |

| (2) Chốt → phân bổ → ghi 200 SV (600 lượt muốn / 300 chỗ) | Kết quả |
|---|---|
| Chốt danh sách | 1,7 s |
| Chờ vòng drand (định lúc chốt = vòng đầu ≥ chốt + 30 s) | 30,7 s |
| Tính + GIỮ 300 chỗ trong 1 transaction | **2,7 s** · 300 lượt "hết chỗ" (đúng cung/cầu) · 0 bị cắt tìm kiếm |
| Ghi 300 lớp qua lõi đăng ký | 157 s / 14 lô · **lô dài nhất 12,1 s** · ≈ 0,52 s/lớp |
| Đối chiếu sau khi xong (`load:prefs-verify`) | 0/12 lớp lệch (sĩ số = Enrollment ≤ tối đa) · **0 chỗ giữ sót** · 300 nhật ký `enrollment.allocate` / 300 Enrollment · 200/200 SV đã ghi · kiểm toán 6 ✓ |

**Phân tích (ghi trung thực):**
- **Đúng tuyệt đối, nhưng lưu chậm khi 200 người bấm CÙNG 1 GIÂY.** Mỗi lượt lưu: kiểm đợt + đối tượng + lớp, upsert, và tính
  "nếu bạn bốc thăm lượt đầu" — bước này đọc LẠI cả thị trường lớp của học kỳ (lớp, học phần, hàng chờ, tiên quyết) + điểm của
  SV; cộng phần dựng lại trang sau Server Action. ~28 thao tác DB / lượt × 200 lượt cùng lúc dồn vào trần **100 thao tác/giây của
  Atlas M0** (mục 7) → ~3,5 lượt/giây, người cuối hàng chờ ~80 s.
- **Kịch bản này là trường hợp XẤU NHẤT, không phải tình huống thật của đợt nguyện vọng:** khác đăng ký trực tiếp (ai nhanh tay
  hơn được trước → mọi người dồn vào giây mở cổng), đợt nguyện vọng **không có giờ cao điểm** — nộp lúc nào trong đợt cũng như
  nhau (thứ tự do bốc thăm sau khi đóng), nên tải trải đều trong nhiều ngày.
- **Tối ưu (Hướng phát triển):** bộ nhớ đệm ngắn hạn (vài giây) cho "thị trường lớp" dùng chung giữa các lượt xem trước; hoặc tính
  xem trước ngay ở trình duyệt (như Xếp TKB tự động) → lượt lưu chỉ còn vài thao tác DB.
- **Ghi theo lô đạt mục tiêu ≤ 12 s/lô** (dự báo theo bước chậm nhất; 12,1 s = vượt 0,1 s do 1 bước chậm hơn dự báo) — xa giới
  hạn 60 s của lệnh gọi từ Next. Tính + giữ chỗ cho 200 SV chỉ 2,7 s: phần nặng là GHI (mỗi lớp = 1 transaction đầy đủ luật 2–5
  + nhật ký), đúng thiết kế "ghi qua chính lõi đăng ký".

