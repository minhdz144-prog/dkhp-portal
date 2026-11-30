/**
 * Origin của request phải trùng host mà trình duyệt đang mở (Vercel / proxy đặt `x-forwarded-host`).
 *
 * Dùng ở ĐẦU mọi route handler nhận POST: khác Server Action, route handler KHÔNG có kiểm tra Origin tự động (chống CSRF).
 * Thiếu Origin cũng từ chối — trình duyệt luôn gửi Origin với POST, kể cả form thường khi tắt JavaScript.
 */
export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  let host: string;
  try {
    host = new URL(origin).host;
  } catch {
    return false;
  }
  const allowed = [request.headers.get("x-forwarded-host"), request.headers.get("host"), new URL(request.url).host];
  return allowed.some((h) => h && h.split(",")[0].trim() === host);
}
