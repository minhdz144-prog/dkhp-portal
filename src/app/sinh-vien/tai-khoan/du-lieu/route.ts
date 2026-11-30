import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth-guard";
import { safeFileName } from "@/lib/csv";
import { sameOrigin } from "@/lib/same-origin";
import { exportMyData } from "@/server/services/export.service";

/**
 * POST /sinh-vien/tai-khoan/du-lieu — TẢI DỮ LIỆU CỦA TÔI (T11.02), form thường ở trang Tài khoản (không cần React chạy).
 *
 * POST chứ không GET: backend đếm lượt (3/ngày) + ghi nhật ký, mà GET không bao giờ ghi (T6.00). Thứ tự: phiên + vai trò →
 * Origin (route handler không có kiểm Origin tự động) → backend. Theo phiên, không nhận id → không có IDOR.
 * Lỗi trả CHỮ (text/plain) không kèm `attachment` → hiện thành trang chữ, không bị lưu thành tệp .json hỏng.
 */

const STATUS: Record<string, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  PASSWORD_CHANGE_REQUIRED: 403,
  EXPORT_LIMIT: 429,
  BACKEND_UNAVAILABLE: 503,
  BACKEND_TIMEOUT: 504,
};

function text(message: string, status: number): Response {
  return new Response(`${message}\n`, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
}

export async function POST(request: Request) {
  const guard = await requireRole("student");
  if (!guard.ok) return text(guard.error, STATUS[guard.code ?? ""] ?? 403);
  if (!sameOrigin(request)) return text("Yêu cầu không hợp lệ.", 403);
  const res = await exportMyData();
  if (!res.ok) return text(res.error, STATUS[res.code ?? ""] ?? 502);
  const code = res.data.profile.studentCode ?? res.data.profile.username ?? guard.data.username;
  const day = res.data.meta.generatedAt.slice(0, 10).replaceAll("-", "");
  return new Response(`${JSON.stringify(res.data, null, 2)}\n`, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${safeFileName(`ntt-site-${code}-${day}.json`)}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/** Mở thẳng URL (vd. sau khi đăng nhập lại qua `?next=`) → về trang Tài khoản; GET không bao giờ xuất dữ liệu. */
export async function GET() {
  redirect("/sinh-vien/tai-khoan");
}
