/**
 * Tập giá trị cố định dùng chung FE ↔ backend (T6.05): loại thông báo + hành động nhật ký kiểm toán.
 * Trước đây khai báo trong `src/models/*` (Mongoose); tách ra đây để giao diện không còn phụ thuộc tầng model
 * (model TS bị xóa ở T6.06). Backend Python giữ cùng danh sách: `notification_service.NotificationType`,
 * `admin_common.AuditAction` + `enrollment_service` (phải đổi đồng thời 2 nơi).
 */

export const NOTIFICATION_TYPES = [
  "enrollment.registered",
  "enrollment.cancelled",
  "enrollment.promoted",
  "waitlist.skipped",
  "grade.published",
  "account.password_reset",
  // PĐT sửa email trường cấp / ngày sinh của tài khoản (T11.03)
  "account.contact_changed",
  // Kết quả đợt nguyện vọng (Gđ 12) — đúng 1 thông báo / SV, ghi cùng transaction với kết quả
  "allocation.result",
  // PĐT hủy lớp học phần (Gđ 13) — SV đã đăng ký / đang chờ + GV phụ trách, đúng 1 thông báo / người
  "class.cancelled",
  // Học phí (Gđ 14): đã nhận tiền qua VNPay (ghi CÙNG transaction xác nhận — đúng 1) · PĐT đã hoàn tay phần thừa
  "payment.paid",
  "tuition.refunded",
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

/** Các hành động được ghi nhật ký (luật 7: mọi thao tác đăng ký/hủy). */
export const AUDIT_ACTIONS = [
  "enrollment.register",
  "enrollment.cancel",
  "enrollment.promote",
  // Ghi kết quả đợt nguyện vọng (Gđ 12, actorRole "system") — qua CHÍNH transaction đăng ký với chỗ đã giữ
  "enrollment.allocate",
  "waitlist.join",
  "waitlist.leave",
  "grade.update",
  "grade.lock",
  "admin.create",
  "admin.update",
  "admin.delete",
  "admin.reconcile",
  "auth.login",
  "auth.login_failed",
  // Trợ lý AI (Gđ 10): đồng ý / rút đồng ý gửi dữ liệu cho Google — nhật ký KHÔNG có nội dung trò chuyện
  "assistant.consent.grant",
  "assistant.consent.withdraw",
  // SV tải tệp dữ liệu của chính mình (T11.02) — không ghi nội dung tệp
  "account.export",
  // Mật khẩu ban đầu bị vô hiệu sau 10 lần nhập sai cộng dồn (T11.03, actorRole "system")
  "account.initial_password_voided",
  // Chủ tài khoản tự đặt lại bằng mã qua email (T11.04) — không ghi mã, địa chỉ
  "account.password_reset_self",
  // Đợt nguyện vọng (Gđ 12): chốt danh sách · phân bổ (tính + giữ chỗ) · ghi xong · dừng ghi và trả chỗ
  "admin.allocation_freeze",
  "admin.allocation_run",
  "admin.allocation_apply",
  "admin.allocation_stop",
  // Hủy lớp học phần (Gđ 13) — dọn từng SV ghi "enrollment.cancel" / "waitlist.leave" (actorRole "admin")
  "admin.cancel_class",
  // Học phí (Gđ 14): SV tạo lệnh · hệ thống xác nhận đã trả / thất bại / cần đối soát / hết hạn · PĐT đánh dấu đã hoàn tay
  "payment.create",
  "payment.paid",
  "payment.failed",
  "payment.review",
  "payment.expire",
  "admin.tuition_refund",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];
