import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { ApiError, apiGet, SESSION_COOKIE } from "@/lib/api/server";
import { FIRST_PASSWORD_PATH, isRole, ROLE_HOME, type Role } from "@/lib/roles";
import { fail, ok, type ServiceResult } from "@/types/result";

/**
 * DATA ACCESS LAYER cho phiên đăng nhập — nơi DUY NHẤT đọc phiên ở server.
 *
 * Phân quyền 2 tầng:
 *  - src/proxy.ts: kiểm tra lạc quan bằng cookie (nhanh, chỉ để chuyển hướng sớm — KHÔNG phải bảo mật)
 *  - File này: kiểm tra CÓ THẨM QUYỀN — hỏi backend FastAPI `GET /auth/me` (đọc phiên thật từ DB)
 *
 * Từ Giai đoạn 6 (T6.02) phiên do FastAPI quản lý (cookie httpOnly `lt_session`, DB chỉ lưu bản băm token).
 * Với `cacheComponents`, component gọi các hàm ở đây phải nằm trong <Suspense> (đọc cookie là dữ liệu theo request).
 */

export type CurrentUser = {
  id: string;
  name: string;
  username: string;
  role: Role;
  /** Đang dùng mật khẩu ban đầu / mật khẩu tạm → phải đổi trước khi dùng tiếp (T11.03; backend chặn ở API). */
  mustChangePassword: boolean;
};


/**
 * Đọc phiên 1 lần cho mỗi request (React `cache` khử trùng lặp giữa layout, page, component).
 * ⚠ KHÔNG cache chéo request: phiên bị thu hồi (đặt lại mật khẩu, đổi mật khẩu ở thiết bị khác) phải mất hiệu lực
 * NGAY — bài học Phiên 6 (cookie cache 5 phút làm phiên đã thu hồi vẫn dùng được, phát hiện bằng `db:check-users`).
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  try {
    const user = await apiGet<Omit<CurrentUser, "mustChangePassword"> & { mustChangePassword?: boolean }>("/auth/me");
    // Chỉ trả trường cần thiết — không đưa token ra component. `?? false`: backend cũ chưa có trường này (thứ tự deploy)
    return isRole(user.role)
      ? { id: user.id, name: user.name, username: user.username, role: user.role, mustChangePassword: user.mustChangePassword ?? false }
      : null;
  } catch (error) {
    // Phiên hết hạn / bị thu hồi / cookie giả → coi như chưa đăng nhập. Lỗi khác (backend sập) → error.tsx
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
});

/**
 * Dùng trong page/layout của khu vực cần đăng nhập.
 * Chưa đăng nhập → /dang-nhap; sai vai trò → về khu vực của mình; còn cờ đổi mật khẩu → trang đổi mật khẩu lần đầu.
 * `redirect()` ném lỗi nên dừng render.
 */
export async function requirePageUser(role: Role): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect(`/dang-nhap?next=${encodeURIComponent(ROLE_HOME[role])}`);
  if (user.role !== role) redirect(ROLE_HOME[user.role]);
  if (user.mustChangePassword) redirect(FIRST_PASSWORD_PATH);
  return user;
}

/**
 * Dùng ĐẦU MỌI Server Action: kiểm tra phiên + vai trò (RBAC), trả kết quả chuẩn service.
 *
 *   const guard = await requireRole("admin");
 *   if (!guard.ok) return guard;
 *   const user = guard.data;
 */
export async function requireRole(...roles: Role[]): Promise<ServiceResult<CurrentUser>> {
  const user = await getCurrentUser();
  if (!user) return fail("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.", "UNAUTHENTICATED");
  if (!roles.includes(user.role)) return fail("Bạn không có quyền thực hiện thao tác này.", "FORBIDDEN");
  // Vai trò TRƯỚC, cờ SAU (cùng thứ tự với API)
  if (user.mustChangePassword) return fail("Bạn cần đổi mật khẩu lần đầu trước khi dùng tiếp.", "PASSWORD_CHANGE_REQUIRED");
  return ok(user);
}
