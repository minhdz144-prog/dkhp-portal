"""Khai báo index của các collection do backend Python quản lý.

Gọi `ensure_indexes(db)` lúc khởi động app và trong kiểm thử (DB `dkhp_pytest`). `create_index` idempotent:
index đã có (cùng khóa + tùy chọn) thì bỏ qua. Các collection nghiệp vụ cũ (do Mongoose tạo index) được bổ sung
ở phase 3 (lõi đăng ký) để DB kiểm thử có đủ unique index như DB thật.
"""

import logging

from pymongo import ASCENDING, DESCENDING, IndexModel
from pymongo.asynchronous.database import AsyncDatabase
from pymongo.errors import OperationFailure

from app.core.db import Doc

logger = logging.getLogger("lo_trinh")

INDEXES: dict[str, list[IndexModel]] = {
    # Phiên đăng nhập (thay bảng `session` của Better Auth): token chỉ lưu dạng băm, tự xóa khi hết hạn
    "auth_sessions": [
        IndexModel([("tokenHash", ASCENDING)], unique=True, name="tokenHash_unique"),
        IndexModel([("userId", ASCENDING)], name="userId"),
        IndexModel([("expiresAt", ASCENDING)], expireAfterSeconds=0, name="expiresAt_ttl"),
    ],
    # Rate limit đăng nhập theo IP (10 lần / 60 giây) — bản ghi tự xóa sau 60 giây
    "login_attempts": [
        IndexModel([("ip", ASCENDING), ("at", ASCENDING)], name="ip_at"),
        IndexModel([("at", ASCENDING)], expireAfterSeconds=60, name="at_ttl"),
    ],
    # Tài khoản (cấu trúc Better Auth). Adapter MongoDB của Better Auth KHÔNG tạo index → trùng tên đăng nhập/email
    # chỉ được chặn bằng code (2 yêu cầu song song lọt được). T6.05: unique index ở DB (DB thật đã kiểm: 325/325 không
    # trùng) → tạo tài khoản trong transaction bị E11000 khi trùng → hủy cả hồ sơ.
    "user": [
        IndexModel([("username", ASCENDING)], unique=True, name="username_1"),
        IndexModel([("email", ASCENDING)], unique=True, name="email_1"),
    ],
    "account": [IndexModel([("userId", ASCENDING), ("providerId", ASCENDING)], unique=True)],
    # Khóa tạm tài khoản — giống model LoginLock (TS)
    "loginlocks": [
        IndexModel([("username", ASCENDING)], unique=True, name="username_1"),
        IndexModel([("lastFailedAt", ASCENDING)], expireAfterSeconds=24 * 60 * 60, name="lastFailedAt_1"),
    ],
    # ---- Collection nghiệp vụ (T6.03) — SAO Y index của model Mongoose (`src/models/*.ts`), cùng tên mặc định
    # ("trường_1_…") → trên DB thật là no-op; trên DB kiểm thử có đủ unique index như thật (phòng thủ tầng DB).
    # Bỏ text index (tìm kiếm dùng regex đã escape, không dùng $text).
    "enrollments": [
        # luật 5 + idempotent: 1 SV không đăng ký 2 lần cùng lớp / 2 lớp cùng học phần trong học kỳ
        IndexModel([("studentId", ASCENDING), ("classSectionId", ASCENDING)], unique=True),
        IndexModel([("studentId", ASCENDING), ("semesterId", ASCENDING), ("courseId", ASCENDING)], unique=True),
        IndexModel([("classSectionId", ASCENDING)]),
        # Gđ 14 (review L4): công nợ học phí gom Enrollment theo học kỳ — index MỚI có tên (không đụng index cũ)
        IndexModel([("semesterId", ASCENDING), ("studentId", ASCENDING)], name="semester_student"),
    ],
    "waitlistentries": [
        IndexModel([("studentId", ASCENDING), ("classSectionId", ASCENDING)], unique=True),
        IndexModel([("studentId", ASCENDING), ("semesterId", ASCENDING), ("courseId", ASCENDING)], unique=True),
        IndexModel([("classSectionId", ASCENDING), ("createdAt", ASCENDING), ("_id", ASCENDING)]),
    ],
    "classsections": [
        IndexModel([("semesterId", ASCENDING), ("code", ASCENDING)], unique=True),
        IndexModel([("semesterId", ASCENDING), ("courseId", ASCENDING), ("status", ASCENDING)]),
        IndexModel([("lecturerId", ASCENDING), ("semesterId", ASCENDING)]),
    ],
    "students": [
        IndexModel([("userId", ASCENDING)], unique=True),
        IndexModel([("studentCode", ASCENDING)], unique=True),
        IndexModel([("majorId", ASCENDING), ("cohort", ASCENDING)]),
    ],
    "lecturers": [
        IndexModel([("userId", ASCENDING)], unique=True),
        IndexModel([("lecturerCode", ASCENDING)], unique=True),
        IndexModel([("facultyId", ASCENDING)]),
    ],
    "courses": [
        IndexModel([("code", ASCENDING)], unique=True),
        IndexModel([("facultyId", ASCENDING), ("isActive", ASCENDING)]),
    ],
    "semesters": [
        IndexModel([("code", ASCENDING)], unique=True),
        # tối đa 1 học kỳ hiện tại
        IndexModel([("isCurrent", ASCENDING)], unique=True, partialFilterExpression={"isCurrent": True}),
        IndexModel([("startDate", DESCENDING)]),
    ],
    "registrationperiods": [IndexModel([("semesterId", ASCENDING), ("openAt", ASCENDING), ("closeAt", ASCENDING)])],
    "grades": [
        IndexModel([("studentId", ASCENDING), ("courseId", ASCENDING), ("semesterId", ASCENDING)], unique=True),
        IndexModel([("studentId", ASCENDING), ("semesterId", ASCENDING)]),
        IndexModel([("classSectionId", ASCENDING)]),
    ],
    "curriculums": [
        IndexModel([("majorId", ASCENDING), ("cohort", ASCENDING)], unique=True),
        IndexModel([("semesters.courses.courseId", ASCENDING)]),
    ],
    "majors": [IndexModel([("code", ASCENDING)], unique=True), IndexModel([("facultyId", ASCENDING)])],
    "faculties": [IndexModel([("slug", ASCENDING)], unique=True)],
    "notifications": [
        IndexModel([("userId", ASCENDING), ("readAt", ASCENDING), ("createdAt", DESCENDING)]),
        IndexModel([("userId", ASCENDING), ("createdAt", DESCENDING)]),
        IndexModel([("createdAt", ASCENDING)], expireAfterSeconds=90 * 24 * 60 * 60),
    ],
    "auditlogs": [
        IndexModel([("actorId", ASCENDING), ("createdAt", DESCENDING)]),
        IndexModel([("targetType", ASCENDING), ("targetId", ASCENDING), ("createdAt", DESCENDING)]),
        IndexModel([("action", ASCENDING), ("createdAt", DESCENDING)]),
    ],
    # ---- Trợ lý AI (Gđ 10). TTL theo `expiresAt` + expireAfterSeconds=0 → đổi số ngày lưu = đổi giá trị ghi vào doc
    # (đổi tùy chọn index về sau KHÔNG ăn: xung đột index bị bỏ qua, xem ensure_indexes)
    "assistant_conversations": [
        IndexModel([("userId", ASCENDING), ("updatedAt", DESCENDING)], name="userId_updatedAt"),
        # unique (userId, messages.clientId) không dùng được trên mảng → mảng `clientIds` + index thường
        IndexModel([("userId", ASCENDING), ("clientIds", ASCENDING)], name="userId_clientIds"),
        IndexModel([("expiresAt", ASCENDING)], expireAfterSeconds=0, name="expiresAt_ttl"),
    ],
    # khóa đang chạy, lượt/phút + lượt/ngày SV, lượt gọi toàn hệ thống (phút + ngày), cờ hết ngày, công tắc — KHÔNG WIPE
    "assistant_usage": [
        IndexModel([("kind", ASCENDING), ("userId", ASCENDING), ("at", ASCENDING)], name="kind_userId_at"),
        IndexModel([("expiresAt", ASCENDING)], expireAfterSeconds=0, name="expiresAt_ttl"),
    ],
    # Bộ đếm hạn mức dùng chung (T11.02: xuất dữ liệu; T11.04: quên mật khẩu) — `expiresAt` theo từng khóa, KHÔNG WIPE
    "usage_counters": [IndexModel([("expiresAt", ASCENDING)], expireAfterSeconds=0, name="expiresAt_ttl")],
    # Quên mật khẩu (T11.04): mã yêu cầu chỉ lưu SHA-256, mã 8 số chỉ lưu HMAC; tự xóa sau 24 giờ. KHÔNG có IP.
    "password_resets": [
        IndexModel([("requestHash", ASCENDING)], unique=True, name="requestHash_unique"),
        IndexModel([("userId", ASCENDING), ("status", ASCENDING)], name="userId_status"),
        IndexModel([("purgeAt", ASCENDING)], expireAfterSeconds=0, name="purgeAt_ttl"),
    ],
    # Mail GIẢ của kiểm thử (không dùng ở bản deploy)
    "mail_outbox": [
        IndexModel([("to", ASCENDING)], name="to"),
        IndexModel([("expiresAt", ASCENDING)], expireAfterSeconds=0, name="expiresAt_ttl"),
    ],
    "news": [
        IndexModel([("slug", ASCENDING)], unique=True),
        IndexModel([("category", ASCENDING), ("publishedAt", DESCENDING)]),
        IndexModel([("isPublished", ASCENDING), ("publishedAt", DESCENDING)]),
    ],
    # ---- Đăng ký theo nguyện vọng (Gđ 12) — collection RIÊNG: không nơi nào coi đợt nguyện vọng là đợt trực tiếp
    "preferenceperiods": [IndexModel([("semesterId", ASCENDING), ("openAt", ASCENDING), ("closeAt", ASCENDING)])],
    "coursepreferences": [
        IndexModel([("periodId", ASCENDING), ("studentId", ASCENDING)], unique=True, name="periodId_studentId_unique"),
        IndexModel([("studentId", ASCENDING), ("updatedAt", DESCENDING)], name="studentId_updatedAt"),
    ],
    # 1 lần chạy / đợt (CAS `runId` của đợt + index unique chặn chốt 2 lần)
    "allocationruns": [IndexModel([("periodId", ASCENDING)], unique=True, name="periodId_unique")],
    "allocationresults": [
        IndexModel([("runId", ASCENDING), ("studentId", ASCENDING)], unique=True, name="runId_studentId_unique"),
        IndexModel([("runId", ASCENDING), ("position", ASCENDING)], name="runId_position"),
        # lô ghi tìm SV kế tiếp CHƯA ghi theo lượt (review L12: không quét lại SV đã ghi) + chỗ giữ = mục chưa có kết
        # quả
        IndexModel(
            [("runId", ASCENDING), ("apply.status", ASCENDING), ("position", ASCENDING)],
            name="runId_applyStatus_position",
        ),
        IndexModel([("apply.sections.outcome", ASCENDING)], name="applySectionsOutcome"),
        IndexModel([("studentId", ASCENDING)], name="studentId"),
    ],
    # ---- Học phí (Gđ 14, P3). Index có TÊN, tạo 1 lần ở P3 (RT8). `one_pending_per_student_semester`: 2 tab cùng bấm =
    # 1 lệnh. `paid_transaction_no_unique` CHỈ áp lệnh `paid` có mã GD (giao dịch HỦY của VNPay có mã "0" — không được
    # đụng).
    "tuitionpayments": [
        IndexModel([("txnRef", ASCENDING)], unique=True, name="txnRef_unique"),
        IndexModel([("studentId", ASCENDING), ("semesterId", ASCENDING)], name="student_semester"),
        IndexModel([("semesterId", ASCENDING), ("status", ASCENDING)], name="semester_status"),
        IndexModel(
            [("studentId", ASCENDING), ("semesterId", ASCENDING)],
            unique=True,
            partialFilterExpression={"status": "pending"},
            name="one_pending_per_student_semester",
        ),
        IndexModel(
            [("gateway.transactionNo", ASCENDING)],
            unique=True,
            partialFilterExpression={"status": "paid", "gateway.transactionNo": {"$exists": True}},
            name="paid_transaction_no_unique",
        ),
    ],
    "tuitionrefunds": [
        IndexModel([("studentId", ASCENDING), ("semesterId", ASCENDING)], name="student_semester"),
        IndexModel([("semesterId", ASCENDING)], name="semester"),
    ],
}


_INDEX_CONFLICT_CODES = {85, 86}  # IndexOptionsConflict, IndexKeySpecsConflict


async def ensure_indexes(db: AsyncDatabase[Doc]) -> None:
    for name, models in INDEXES.items():
        # Tạo TỪNG index: 1 index xung đột (Mongoose tạo khác tùy chọn) không được kéo theo bỏ qua các index còn lại
        # của collection — nhất là unique index (lớp phòng thủ thứ 2 của luật 5)
        for model in models:
            try:
                await db[name].create_indexes([model])
            except OperationFailure as e:
                if e.code == 11000:
                    # Dữ liệu CŨ đã trùng (vd. 2 tài khoản cùng tên đăng nhập trên 1 DB khác) → KHÔNG chặn khởi động
                    # (đăng nhập vẫn phải chạy); kiểm tra trùng trong code vẫn còn. Cần dọn dữ liệu rồi khởi động lại.
                    logger.error(
                        "Không tạo được unique index %s.%s vì dữ liệu đang trùng: %s",
                        name,
                        model.document.get("name"),
                        e.details,
                    )
                    continue
                # Index cũ khác tùy chọn → giữ index cũ, ghi log thay vì làm hỏng khởi động
                if e.code not in _INDEX_CONFLICT_CODES:
                    raise
                logger.warning("Bỏ qua index %s.%s: %s", name, model.document.get("name"), e.details)
