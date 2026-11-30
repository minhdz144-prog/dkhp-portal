# Sơ đồ hệ thống Ntt.site (cho báo cáo — Chương 3, 4)

> Viết bằng **Mermaid**: GitHub / VS Code hiển thị trực tiếp; xuất ảnh PNG/SVG cho báo cáo tại https://mermaid.live (dán mã → Actions → PNG).
> Nguồn sự thật: `backend/app/repositories/indexes.py` + `backend/app/seed/__main__.py` (cấu trúc document), `backend/app/services/enrollment_service.py` (luồng đăng ký). Cập nhật 22/11/2026 (Giai đoạn 11: vòng đời mật khẩu — mục 1, 2, 3c, 4; phần còn lại giữ từ 12/11, T6.06 — backend Python; cấu trúc dữ liệu KHÔNG đổi so với bản Mongoose, kiểm bằng dấu vân tay seed).

## 1. Sơ đồ thực thể – liên kết (ERD, MongoDB)

Ký hiệu: `||--o{` = một – nhiều. Bảng `user`/`account` giữ cấu trúc của Better Auth cũ (mật khẩu scrypt) — từ T6.02 do FastAPI quản lý, phiên ở `auth_sessions` (chỉ lưu SHA-256 của token); hồ sơ nghiệp vụ `Student`/`Lecturer` liên kết qua `userId`.

```mermaid
erDiagram
  USER ||--o| STUDENT : "userId"
  USER ||--o| LECTURER : "userId"
  USER ||--o{ NOTIFICATION : "nhận"
  USER ||--o{ AUDIT_LOG : "thực hiện (actorId)"
  USER ||--o{ PASSWORD_RESET : "yêu cầu đặt lại"
  FACULTY ||--o{ MAJOR : "có"
  FACULTY ||--o{ LECTURER : "thuộc"
  MAJOR ||--o{ STUDENT : "học"
  MAJOR ||--o{ CURRICULUM : "CTĐT theo khóa"
  CURRICULUM }o--o{ COURSE : "học kỳ → học phần (lồng)"
  COURSE }o--o{ COURSE : "tiên quyết (lồng, minScore)"
  SEMESTER ||--o{ REGISTRATION_PERIOD : "đợt đăng ký"
  SEMESTER ||--o{ CLASS_SECTION : "mở lớp"
  COURSE ||--o{ CLASS_SECTION : "của học phần"
  LECTURER ||--o{ CLASS_SECTION : "phân công"
  STUDENT ||--o{ ENROLLMENT : "đăng ký"
  CLASS_SECTION ||--o{ ENROLLMENT : "gồm"
  STUDENT ||--o{ WAITLIST_ENTRY : "chờ"
  CLASS_SECTION ||--o{ WAITLIST_ENTRY : "hàng chờ"
  STUDENT ||--o{ GRADE : "có điểm"
  CLASS_SECTION ||--o{ GRADE : "nhập ở lớp"

  USER {
    string username UK
    string email UK "nội bộ .local hoặc email trường cấp"
    string role
    string dateOfBirth "YYYY-MM-DD, tùy chọn (T11.03)"
    bool mustChangePassword "cờ bắt đổi lần đầu"
    date initialPasswordExpiresAt "hạn 14 ngày"
    int initialPasswordFailures "sai cộng dồn ≤ 10"
    int passwordVersion "phiên phải khớp"
  }
  PASSWORD_RESET {
    string requestHash UK "SHA-256 mã yêu cầu"
    string usernameKey "băm, không lưu chữ gõ vào"
    ObjectId userId "null nếu giả / bị chặn"
    string status "queued → sending → sent | failed; used, superseded, decoy, limited"
    string codeHash "HMAC mã 8 số"
    int attempts "≤ 5"
    date expiresAt "10 phút"
    date purgeAt "TTL 24 giờ, KHÔNG lưu IP"
  }
  USAGE_COUNTER {
    string _id "khóa: export / pwreset / mail…"
    int count
    date expiresAt "TTL theo từng khóa"
  }
  STUDENT {
    ObjectId userId UK
    string studentCode UK
    string fullName
    ObjectId majorId FK
    int cohort
    string status
    int enrollmentRevision "khóa theo SV"
  }
  LECTURER {
    ObjectId userId UK
    string lecturerCode UK
    string fullName
    ObjectId facultyId FK
  }
  COURSE {
    string code UK
    string name
    int credits
    array prerequisites "courseId + minScore"
  }
  CURRICULUM {
    ObjectId majorId FK
    int cohort
    array semesters "index → courses[type]"
    string officialUrl
  }
  SEMESTER {
    string code UK
    date startDate
    date endDate
    int minCredits
    int maxCredits
    bool isCurrent "duy nhất 1"
  }
  REGISTRATION_PERIOD {
    ObjectId semesterId FK
    date openAt
    date closeAt
    date cancelDeadline
    array targetCohorts
    array targetMajorIds
  }
  CLASS_SECTION {
    ObjectId semesterId FK
    ObjectId courseId FK
    string code
    ObjectId lecturerId FK
    int capacity
    int enrolledCount "≤ capacity"
    array schedule "thứ, tiết 1–16, tuần, phòng"
    string status
  }
  ENROLLMENT {
    ObjectId studentId FK
    ObjectId classSectionId FK
    ObjectId semesterId "lưu lặp"
    ObjectId courseId "lưu lặp"
    int credits "lưu lặp"
  }
  WAITLIST_ENTRY {
    ObjectId studentId FK
    ObjectId userId "nhận thông báo"
    ObjectId classSectionId FK
    ObjectId semesterId "lưu lặp"
    ObjectId courseId "lưu lặp"
    date createdAt "thứ tự hàng"
  }
  GRADE {
    ObjectId studentId FK
    ObjectId courseId FK
    ObjectId semesterId FK
    number attendance
    number midterm
    number final
    number finalScore
    string letter
    bool isLocked
  }
  NOTIFICATION {
    ObjectId userId FK
    string type
    string title
    string href "chỉ nội bộ"
    date readAt
    date createdAt "TTL 90 ngày"
  }
  AUDIT_LOG {
    ObjectId actorId
    string actorRole
    string action
    string targetType
    ObjectId targetId
    mixed metadata
  }
```

**Index đáng chú ý (đưa vào báo cáo):**
- `Enrollment`: unique `(studentId, classSectionId)` chặn đăng ký trùng lớp và bấm 2 lần; unique `(studentId, semesterId, courseId)` chặn luật 5 ở tầng DB.
- `Semester`: partial unique `isCurrent: true` (chỉ 1 học kỳ hiện tại).
- `ClassSection`: unique `(semesterId, code)`.
- `Notification`: `(userId, readAt, createdAt)` + TTL.
- `WaitlistEntry` (T5.05): unique `(studentId, classSectionId)` + unique `(studentId, semesterId, courseId)` (mỗi học phần chờ 1 lớp); `(classSectionId, createdAt, _id)` lấy người đầu hàng + đếm vị trí.
- `News`: text index `default_language: "none"` (tìm kiếm tiếng Việt).
- `LoginLock`: TTL 1 ngày.
- `TuitionPayment` (Gđ 14): unique `txnRef` (`HP` + yyMMdd + 12 base32 — không lộ ObjectId); partial unique `(studentId, semesterId)` khi
  `status: pending` (2 tab = 1 lệnh); partial unique `gateway.transactionNo` CHỈ khi `paid` (giao dịch hủy của VNPay có mã `0`).
  `TuitionRefund`: `(studentId, semesterId)`. `Enrollment` thêm `(semesterId, studentId)` cho công nợ theo học kỳ.

## 2. Use case theo vai trò

```mermaid
flowchart LR
  K((Khách))
  SV((Sinh viên))
  GV((Giảng viên))
  PDT((Phòng Đào tạo))

  subgraph Cong["Cổng công khai"]
    U1[Xem trang chủ, thông báo theo chuyên mục, tìm kiếm]
    U2[Xem CTĐT dạng cây, khoa/viện, văn bản]
    U3[Đăng nhập · đổi mật khẩu lần đầu]
    U4[Quên mật khẩu: mã 8 số qua email trường cấp — T11.04]
  end
  subgraph KhuSV["Khu sinh viên"]
    S1[Đăng ký / hủy học phần — xem trước vi phạm 6 luật]
    S6[Xếp TKB tự động theo sở thích — T5.04]
    S7[Vào / rời danh sách chờ khi lớp đầy — T5.05]
    S8[Bản đồ tuyến CTĐT · dự kiến tốt nghiệp · nếu rớt — T5.03]
    S2[Xem TKB tuần · xuất .ics · in]
    S3[Xem điểm, GPA, tiến độ CTĐT]
    S4[Nhận thông báo cá nhân]
    S5[Đổi mật khẩu]
    S9[Trợ lý AI — T10]
    S10[Tải dữ liệu của tôi (JSON) — T11.02]
  end
  subgraph KhuGV["Khu giảng viên"]
    G1[Xem lớp được phân công + lịch dạy, .ics]
    G2[Nhập điểm · khóa điểm]
    G3[Xuất danh sách lớp CSV]
  end
  subgraph KhuPDT["Khu Phòng Đào tạo"]
    P1[Quản lý học kỳ, học phần, lớp, đợt đăng ký]
    P2[Quản lý tin tức, người dùng, khoa–ngành]
    P3[Bảng điều khiển + nhật ký hệ thống]
    P4[Đồng bộ sĩ số · xuất CSV mọi lớp]
    P5[Cấp tài khoản (mật khẩu ban đầu) · email & ngày sinh · đặt lại mật khẩu — T11.03]
  end

  K --> U1 & U2 & U3
  SV --> U1 & U3 & U4 & S1 & S2 & S3 & S4 & S5 & S6 & S7 & S8 & S9 & S10
  GV --> U3 & U4 & G1 & G2 & G3 & S4 & S5
  PDT --> U3 & P1 & P2 & P3 & P4 & P5
```

## 3. Tuần tự: đăng ký học phần (sau T3.07)

```mermaid
sequenceDiagram
  autonumber
  actor SV as Sinh viên
  participant UI as Màn hình đăng ký (client)
  participant A as registerClassAction
  participant S as FastAPI enrollment_service
  participant DB as MongoDB Atlas
  SV->>UI: chọn lớp
  UI->>UI: evaluateRegistration() — xem trước vi phạm ngay trên trình duyệt
  SV->>UI: Gửi
  UI->>A: Server Action (kiểm Origin — chống CSRF)
  A->>A: requireRole("student") + Zod
  A->>S: POST /me/enrollments (cookie phiên + X-Internal-Key)
  S->>S: require_role("student") + Pydantic
  S->>DB: đọc SV, lớp, học phần, đợt, điểm tiên quyết
  S->>S: luật 1 + chạy thử luật 2–6 → vi phạm thì dừng
  S->>DB: GIỮ CHỖ: findOneAndUpdate {$expr enrolledCount < capacity} $inc +1
  alt hết chỗ
    S-->>SV: CLASS_FULL
  else giữ được chỗ
    S->>DB: transaction: $inc enrollmentRevision (khóa SV) → đọc lại → luật 2–5 → Enrollment → AuditLog → commit
    alt transaction không thành
      S->>DB: TRẢ CHỖ $inc −1
      S-->>SV: lỗi kèm mã (SCHEDULE_CONFLICT…)
    else thành công
      S->>DB: Notification (cố gắng hết sức)
      S-->>SV: ok + tổng tín chỉ
    end
  end
```

## 3b. Tuần tự: hủy đăng ký khi lớp có danh sách chờ — "chuyển chỗ" (T5.05)

```mermaid
sequenceDiagram
  autonumber
  actor A as SV hủy
  actor B as SV đầu hàng chờ
  actor X as SV ngoài hàng chờ
  participant S as FastAPI enrollment_service
  participant DB as MongoDB Atlas
  A->>S: DELETE /me/enrollments/{lớp}
  S->>DB: chạm updatedAt của lớp ("đánh dấu bận" — đồng bộ sĩ số không chạy xen)
  S->>DB: transaction: khóa SV → xóa Enrollment → AuditLog → commit
  Note over S,DB: KHÔNG trả chỗ — enrolledCount giữ nguyên (chỗ vẫn "đang giữ")
  S->>DB: findOneAndDelete người ĐẦU hàng (nguyên tử, sắp theo createdAt)
  S->>DB: transaction dùng chung commitWithHeldSeat(B): khóa SV → luật 2–5 → Enrollment → xóa hàng chờ cùng học phần → AuditLog enrollment.promote
  alt B không còn hợp lệ (trùng lịch / đủ tín chỉ…)
    S->>DB: Notification waitlist.skipped (lý do) → lấy người kế, lặp lại
  else thành công
    S->>DB: Notification enrollment.promoted → B
  end
  Note over S: hết người chờ → mới TRẢ chỗ ($inc −1)
  X->>S: registerClass() cùng lúc
  S->>DB: WaitlistEntry.exists(lớp)?
  S-->>X: CLASS_FULL — "lớp có người chờ, hãy vào danh sách chờ"
```

## 3e. Tuần tự: hủy lớp học phần — 2 lệnh (Giai đoạn 13)

Chỉ chạy khi học kỳ chưa bắt đầu và mọi đợt đăng ký đã đóng ≥ 5 phút (không đợt nào mở trong 15 phút). "Xong" ⇔ `enrolledCount == 0`
dưới trạng thái `cancelled` — sau khi hủy không đường nào tăng được sĩ số, nên đó là trạng thái cuối.

```mermaid
sequenceDiagram
  autonumber
  actor P as PĐT (trình duyệt)
  participant N as Next Server Action
  participant S as FastAPI class_cancel_service
  participant DB as MongoDB Atlas
  P->>N: cancelClassSectionAction(lớp, {lý do, ghi chú, mã lớp gõ lại, sĩ số lúc xem})
  N->>S: POST /admin/class-sections/{id}/cancel (requireRole admin + Zod → Pydantic)
  S->>S: điều kiện: học kỳ chưa bắt đầu · cửa sổ đợt · không giữ chỗ phân bổ · không điểm · mã lớp khớp
  S->>DB: transaction: đọc lại đợt → CAS {status:open, enrolledCount: sĩ số lúc xem} → cancelled + cancellation → AuditLog admin.cancel_class → thông báo GV
  S-->>P: {classCode, enrolledAt}
  loop tới khi done (mỗi lượt ≤ 10 s; hết giờ/mất mạng → tạm dừng, KHÔNG tự gọi lại)
    P->>N: continueCancelAction(lớp) — KHÔNG gửi lý do
    N->>S: POST …/cancel/continue
    S->>DB: khóa thuê cancellation.sweepLock (CAS, 90 s) — người khác đang dọn → busy
    S->>DB: từng mục hàng chờ: transaction {xóa, AuditLog waitlist.leave, thông báo}
    S->>DB: từng SV: đánh dấu bận lớp → transaction {$inc enrollmentRevision, xóa Enrollment, AuditLog enrollment.cancel, thông báo kèm lớp thay thế CÒN MỞ}
    S->>DB: trả 1 chỗ ($inc −1, điều kiện > 0)
    S->>DB: 0 Enrollment ∧ 0 hàng chờ ∧ còn sĩ số ∧ ≥ 5′ sau lúc hủy → CAS hạ về 0 (chỗ rò)
    S->>DB: đọc enrolledCount TRƯỚC → đếm Enrollment, hàng chờ
    S-->>P: {done, removed, remaining, heldSeats, busy}
  end
  Note over P,S: Hủy hàng loạt = pha A lệnh 1 cho CẢ LÔ → pha B lặp lệnh 2 từng lớp (lớp cùng lô không bị gợi ý làm "lớp thay thế")
```

## 3f. Tuần tự: thanh toán học phí qua VNPay sandbox (Giai đoạn 14, P3)

Số tiền tính ở MÁY CHỦ (sổ cái TÍNH: Σ tín chỉ đã đăng ký × đơn giá − đã thu + đã hoàn). **ADR 1:** mọi kết quả MANG CHỮ KÝ VNPay hợp
lệ là sự thật dù ai chuyển tới (IPN · chuỗi trả về · querydr) → cùng đi vào `confirm_payment` (nơi DUY NHẤT ghi `paid`, CAS
idempotent). **ADR 2:** lệnh chờ quá `expiresAt + 5′` luôn rời `pending` (khi có POST chạm tới), tiền về muộn vẫn ghi (`late`).

```mermaid
sequenceDiagram
  autonumber
  actor SV as Sinh viên (trình duyệt)
  participant N as Next (Server Action / route IPN)
  participant S as FastAPI payment_service
  participant DB as MongoDB Atlas
  participant V as VNPay sandbox
  SV->>N: createPaymentAction(học kỳ, số dư đang xem)
  N->>S: POST /me/payments (requireRole student + Zod → Pydantic)
  S->>DB: số dư = totals_for (Enrollment ∪ lệnh paid ∪ lần hoàn) · lệnh chờ cũ? (cùng số tiền + còn > 2′ → trả lại)
  S->>DB: transaction: insert lệnh pending (txnRef HP…, partial unique 1 lệnh chờ/SV/HK) + AuditLog payment.create
  S-->>SV: payUrl đã ký HMAC-SHA512 (chỉ host sandbox.vnpayment.vn — isAllowedPayUrl)
  SV->>V: trả thẻ thử
  par IPN (chỉ bản deploy HTTPS)
    V->>N: GET /api/thanh-toan/vnpay-ipn?… (công khai, không phiên)
    N->>S: POST /payments/vnpay/ipn {query} + khóa nội bộ
    S->>S: parse (chặn khóa trùng, ≤ 4 KB) → kiểm chữ ký + TmnCode — KHÔNG chạm DB trước bước này (sai → 97)
    S->>DB: confirm_payment: CAS status ≠ paid → paid + AuditLog payment.paid + thông báo (CÙNG transaction)
    S-->>V: {"RspCode":"00"} (đã ghi trước đó → "02")
  and Trình duyệt quay về
    V-->>SV: /sinh-vien/hoc-phi/ket-qua?vnp_…&vnp_SecureHash=…
    SV->>N: syncPaymentAction(txnRef, nguyên chuỗi truy vấn)
    N->>S: POST /me/payments/{ref}/sync (lệnh KHÔNG của SV phiên → NOT_FOUND)
    S->>S: chữ ký đúng → confirm_payment (source return) · sai/thiếu → hỏi VNPay
    S->>V: querydr (≤ 1 lần/3 s/lệnh, ≤ 30/giờ/SV) → phản hồi đã ký → confirm_payment (source query)
    S-->>SV: Đã thanh toán / Không thành công / Đang chờ / Đang đối soát
  end
  Note over S,DB: Mọi đường tới cùng lúc → đúng 1 paid, 1 AuditLog, 1 thông báo (pytest P-I7). Lệnh quá hạn + 5′ → querydr 1 lần → luôn rời pending.
```

## 3c. Tuần tự: quên mật khẩu bằng mã 1 lần (T11.04)

```mermaid
sequenceDiagram
  autonumber
  actor U as Người dùng
  participant N as Next (Server Action)
  participant S as FastAPI password_reset_service
  participant DB as MongoDB Atlas
  participant M as Mail (dispatch → SMTP)
  U->>N: mã đăng nhập
  N->>S: POST /auth/password-reset/request (X-Internal-Key)
  S->>DB: bộ đếm IP · tìm user · bộ đếm tài khoản (giờ + ngày) · thay mã cũ của CHÍNH người này · ghi 1 bản ghi queued | decoy | limited
  S-->>N: mã yêu cầu — CÙNG số lệnh, CÙNG chữ dù tài khoản có hay không
  N-->>U: "Nếu … mã đã được gửi"
  Note over N: after() — SAU khi đã trả lời
  N->>S: POST /flush {mã yêu cầu}
  S->>DB: queued → sending + HMAC(mã 8 số) + hạn 10 phút (lưu TRƯỚC khi gửi)
  S->>M: danh sách cho phép? đúng miền? hạn mức ngày? → gửi
  M-->>S: sent | failed (chỉ khi hỏng trước DATA)
  U->>N: mã 8 số + mật khẩu mới
  N->>S: POST /confirm
  S->>DB: tăng lượt thử NGUYÊN TỬ trước khi so (≤ 5) · so HMAC hằng thời gian
  alt mã sai / hết hạn / đã dùng / không có
    S-->>U: "Mã chưa đúng hoặc đã hết hạn." (1 câu duy nhất)
  else đúng
    S->>DB: transaction: CAS used → apply_new_password (mật khẩu, cờ, passwordVersion, thu hồi MỌI phiên, gỡ khóa, hủy mã khác) → AuditLog → thông báo
    S-->>U: "Đã đặt mật khẩu mới"
  end
```

## 3d. Đăng ký theo nguyện vọng (Giai đoạn 12)

**Máy trạng thái đợt + lần chạy** (mỗi bước là 1 lệnh CAS — bấm 2 lần / 2 tab không hỏng):

```mermaid
stateDiagram-v2
    [*] --> SapMo: tạo đợt (công bố mã cam kết)
    SapMo --> DangMo: tới giờ mở
    DangMo --> DaDong: tới giờ đóng
    DaDong --> frozen: Chốt danh sách (≥ 2' sau đóng)<br/>dấu vân tay + vòng drand định trước
    frozen --> computing: Phân bổ chính thức (khóa tính)
    computing --> computed: tính + GIỮ CHỖ trong 1 transaction
    computing --> frozen: sĩ số vừa đổi (thử lại ≤ 3)
    computed --> applying: lô ghi đầu tiên
    applying --> applying: lô ghi ≤ 12 s (1 người ghi)
    applying --> applied: SV cuối đã ghi → công bố bí mật
    frozen --> stopped: Dừng
    computed --> stopped: Dừng ghi và trả chỗ
    applying --> stopped: Dừng ghi và trả chỗ
    applied --> [*]
    stopped --> [*]
```

**Tuần tự: chốt → tính + giữ chỗ → ghi theo lô**

```mermaid
sequenceDiagram
    autonumber
    actor P as Phòng Đào tạo
    participant API as FastAPI (allocation_service)
    participant D as drand (League of Entropy)
    participant DB as MongoDB
    P->>API: Chốt danh sách
    API->>DB: tx: CAS đợt.runId null→run · run{biên nhận đã sắp, dấu vân tay, vòng R} · kết quả (đầu vào chụp lại)
    P->>API: Phân bổ chính thức (sau thời điểm vòng R)
    API->>D: lấy số vòng R (tự kiểm sha256(chữ ký))
    API->>API: khóa = H(bí mật, dấu vân tay, số R) → thứ tự (nhóm, mã lượt) → gói tốt nhất từng SV (hàm thuần)
    API->>DB: tx: CAS computing→computed + kết quả + $inc enrolledCount +k có điều kiện (đủ chỗ mới ghi)
    loop mỗi lô ≤ 12 s (khóa thuê 5', gia hạn mỗi lớp)
        P->>API: Ghi kết quả
        API->>DB: commit_with_held_seat (luật 2–5 + AuditLog enrollment.allocate) → CAS kết quả mục
        API->>DB: tx: SV "đã ghi" + 1 thông báo
    end
    API->>DB: tx: run → applied + AuditLog (bí mật công bố — SV tự kiểm 6 bước)
```

**Dữ liệu (4 collection mới)**

```mermaid
erDiagram
    PreferencePeriod ||--o{ CoursePreference : "nhận"
    PreferencePeriod ||--o| AllocationRun : "chốt 1 lần"
    AllocationRun ||--|{ AllocationResult : "1 / SV tham gia"
    Student ||--o{ CoursePreference : "nộp"
    AllocationResult }o--o{ Enrollment : "ghi qua lõi đăng ký"
    PreferencePeriod {
        ObjectId semesterId
        datetime openAt
        datetime closeAt
        string lotteryCommitment "H(bí mật) — công bố lúc tạo"
        ObjectId runId
    }
    CoursePreference {
        ObjectId periodId
        ObjectId studentId
        array courses "thứ tự ưu tiên + lớp chấp nhận"
        object prefs
        string nonce
        string receipt
    }
    AllocationRun {
        string status
        array receipts "đã sắp"
        string beacon "dấu vân tay"
        object randomness "drand vòng R"
        string secret "chỉ có từ lúc tính"
        object held "chỗ giữ theo lớp"
        object lock "1 người ghi"
    }
    AllocationResult {
        int tier
        string token "mã lượt"
        int position
        array picks
        array unassigned "mã + câu lý do"
        object apply "trạng thái ghi từng lớp"
    }
```

## 4. Triển khai (dự kiến — T3.06; 2 dịch vụ từ Giai đoạn 6)

```mermaid
flowchart LR
  B[Trình duyệt SV/GV/PĐT] -- HTTPS --> V
  subgraph V["Vercel — vùng sin1 (Singapore)"]
    PX[proxy.ts — kiểm cookie lạc quan]
    APP["Next.js 16 — RSC, Server Actions (Zod + requireRole),<br/>route .ics/.csv — KHÔNG kết nối DB"]
    API["FastAPI (Python) — nghiệp vụ, luật,<br/>transaction, phiên đăng nhập"]
    PX --> APP
    APP -- "HTTPS server-to-server<br/>cookie phiên + X-Internal-Key (ghi)" --> API
  end
  API -- "TLS, PyMongo Async" --> M[("MongoDB Atlas<br/>replica set — transaction")]
  API -. "HTTPS (httpx) — Trợ lý AI" .-> GEM["Google Gemini API"]
  API -. "SMTP TLS 465 — quên mật khẩu<br/>MẶC ĐỊNH TẮT trên bản deploy" .-> MAIL["Gmail SMTP"]
  DEV[Máy phát triển] -. "npm run seed / crawl / k6" .-> M
```

- Trình duyệt KHÔNG gọi thẳng FastAPI (rewrites chỉ mở `/api/py/health`); yêu cầu ghi thiếu `X-Internal-Key` → 403.
  CSRF vẫn do Server Action của Next chặn (so `Origin`). Chi tiết: `docs/trien-khai.md`.

- **Ghi chú hiệu năng** (`docs/kiem-thu-tai.md`): gói Atlas Free giới hạn 100 thao tác/giây. Nên đặt vùng Vercel gần vùng Atlas (vd. cùng Singapore) để giảm thời gian đi–về (local đo được 27 ms/lượt).
