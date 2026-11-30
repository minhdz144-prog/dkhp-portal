/**
 * Công tắc tính năng đọc từ biến môi trường của Next (CHỈ ở server — trang tĩnh đọc lúc build, Server Action đọc lúc chạy).
 */

/**
 * Quên mật khẩu qua mail (T11.04). MẶC ĐỊNH TẮT: bản deploy chỉ bật khi đã gửi thử được 1 thư thật từ máy chủ đó.
 * Tắt → không có liên kết, `/quen-mat-khau` trả 404, chữ ở Quyền riêng tư không nhắc tới.
 */
export function passwordResetEnabled(): boolean {
  return process.env.PASSWORD_RESET_ENABLED === "1";
}
