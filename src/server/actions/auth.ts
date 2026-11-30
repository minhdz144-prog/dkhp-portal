"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getCurrentUser, requireRole } from "@/lib/auth-guard";
import { apiSend, ROLE_COOKIE, SESSION_COOKIE } from "@/lib/api/server";
import { FIRST_PASSWORD_PATH, isRole, ROLE_HOME, safeRedirectPath, type Role } from "@/lib/roles";
import { fail, ok, type ServiceResult } from "@/types/result";
import { changePasswordSchema, signInSchema } from "@/validations/auth";

/**
 * Đăng nhập / đăng xuất / đổi mật khẩu — Server Action MỎNG: validate Zod → gọi backend FastAPI (`/auth/*`)
 * → đặt/xóa cookie. Từ T6.02 không còn Better Auth ở đường chạy.
 *
 * Cookie:
 *  - `lt_session` (httpOnly): token phiên — backend chỉ lưu bản băm SHA-256.
 *  - `lt_role` (httpOnly): vai trò, CHỈ để proxy chuyển hướng lạc quan; KHÔNG tin cậy (không ký) — mọi page/action
 *    vẫn hỏi backend qua `requirePageUser`/`requireRole`.
 */

export type SignInState = {
  ok: boolean;
  /** thông báo tiếng Việt hiển thị cho người dùng */
  error?: string;
  /** lỗi theo từng ô nhập (Zod) */
  fieldErrors?: Partial<Record<"username" | "password", string>>;
};

type LoginData = { token: string; expiresAt: string; user: { id: string; name: string; username: string; role: string; mustChangePassword?: boolean } };

/** Câu tiếng Việt cho từng mã lỗi đăng nhập (giữ nguyên câu chữ của bản Better Auth). */
function toFriendlyError(code: string | undefined, message: string): string {
  switch (code) {
    case "ACCOUNT_LOCKED":
    case "NO_ROLE":
      return message;
    case "INVALID_CREDENTIALS":
      return "Mã đăng nhập hoặc mật khẩu chưa đúng. Vui lòng kiểm tra lại.";
    case "RATE_LIMITED":
      return "Bạn thử đăng nhập quá nhiều lần trong thời gian ngắn. Vui lòng đợi 1 phút rồi thử lại.";
    default:
      return "Hệ thống tạm thời không đăng nhập được. Vui lòng thử lại sau ít phút.";
  }
}

async function setSessionCookies(token: string, role: Role, expiresAt: string) {
  const jar = await cookies();
  const common = {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    expires: new Date(expiresAt),
  };
  jar.set(SESSION_COOKIE, token, common);
  jar.set(ROLE_COOKIE, role, common);
}

async function clearSessionCookies() {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
  jar.delete(ROLE_COOKIE);
}

/** Đăng nhập — dùng với `useActionState(signInAction, { ok: false })`; chạy được cả khi trình duyệt tắt JS. */
export async function signInAction(_prev: SignInState, formData: FormData): Promise<SignInState> {
  const parsed = signInSchema.safeParse({
    username: formData.get("username"),
    password: formData.get("password"),
    next: formData.get("next") || undefined,
  });
  if (!parsed.success) {
    const flat = parsed.error.flatten().fieldErrors;
    return {
      ok: false,
      error: "Vui lòng kiểm tra lại thông tin đăng nhập.",
      fieldErrors: { username: flat.username?.[0], password: flat.password?.[0] },
    };
  }

  // apiSend tự gửi kèm IP thật của người dùng (X-Client-IP) → rate limit theo IP ở backend
  const result = await apiSend<LoginData>("POST", "/auth/login", { username: parsed.data.username, password: parsed.data.password });
  if (!result.ok) return { ok: false, error: toFriendlyError(result.code, result.error) };
  const { token, expiresAt, user } = result.data;
  if (!isRole(user.role)) return { ok: false, error: "Tài khoản chưa được phân quyền. Vui lòng liên hệ Phòng Đào tạo." };
  await setSessionCookies(token, user.role, expiresAt);

  // redirect() ném lỗi đặc biệt của Next → gọi ở cuối, ngoài mọi try/catch
  if (user.mustChangePassword) redirect(FIRST_PASSWORD_PATH); // T11.03 — backend vẫn chặn nếu ai đó bỏ qua bước này
  redirect(safeRedirectPath(parsed.data.next, user.role));
}

export async function signOutAction(): Promise<void> {
  // Xóa phiên ở backend (cookie đang có được chuyển tiếp), rồi xóa cookie ở trình duyệt — kể cả khi backend lỗi
  await apiSend("POST", "/auth/logout");
  await clearSessionCookies();
  redirect("/dang-nhap");
}

/**
 * Đổi mật khẩu (mọi vai trò): backend thu hồi MỌI phiên (kể cả phiên đang dùng) và cấp phiên MỚI → đặt lại cookie,
 * người dùng vẫn ở trạng thái đăng nhập trên thiết bị này; cookie cũ (nếu đã bị lộ) hết dùng được.
 * Sai mật khẩu hiện tại → thông báo thân thiện; sai nhiều lần → khóa tạm như đăng nhập.
 */
export async function changePasswordAction(input: unknown): Promise<ServiceResult<{ changed: true }>> {
  const guard = await requireRole("student", "lecturer", "admin");
  if (!guard.ok) return guard;
  const parsed = changePasswordSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ.", "VALIDATION");
  const result = await apiSend<{ changed: true; token: string; expiresAt: string }>("POST", "/auth/change-password", {
    currentPassword: parsed.data.currentPassword,
    newPassword: parsed.data.newPassword,
  });
  if (result.ok) {
    await setSessionCookies(result.data.token, guard.data.role, result.data.expiresAt);
    return ok({ changed: true });
  }
  if (result.code === "INVALID_PASSWORD") return fail("Mật khẩu hiện tại chưa đúng.", "INVALID_PASSWORD");
  if (result.code === "ACCOUNT_LOCKED") return fail(result.error, "ACCOUNT_LOCKED");
  if (result.code === "WEAK_PASSWORD" || result.code === "PASSWORD_CHANGED") return fail(result.error, result.code);
  if (result.code === "VALIDATION") return fail("Mật khẩu mới không hợp lệ (tối thiểu 8 ký tự, có chữ và số).", "VALIDATION");
  if (result.code === "BACKEND_TIMEOUT") return fail(PASSWORD_UNSURE, "BACKEND_TIMEOUT");
  console.error("[changePasswordAction]", result.code, result.error);
  return fail("Chưa đổi được mật khẩu. Vui lòng thử lại.");
}

/** Hết giờ chờ máy chủ: mật khẩu có thể ĐÃ đổi → không báo "chưa đổi được". */
const PASSWORD_UNSURE = "Máy chủ phản hồi chậm, chưa rõ mật khẩu đã đổi hay chưa. Hãy đăng nhập lại bằng mật khẩu mới; chưa được thì dùng mật khẩu cũ.";

export type FirstPasswordState = {
  error?: string;
  fieldErrors?: Partial<Record<"currentPassword" | "newPassword" | "confirmPassword", string>>;
};

/**
 * Đổi mật khẩu LẦN ĐẦU (T11.03) — dùng với `useActionState`, chạy được khi tắt JavaScript. KHÔNG gọi `requireRole` (hàm đó
 * từ chối người còn cờ): tự kiểm phiên; backend kiểm lại phiên + mật khẩu hiện tại. Xong → phiên mới (hạn bình thường) → khu vực.
 */
export async function changeInitialPasswordAction(_prev: FirstPasswordState, formData: FormData): Promise<FirstPasswordState> {
  const user = await getCurrentUser();
  if (!user) redirect("/dang-nhap");
  const parsed = changePasswordSchema.safeParse({
    currentPassword: formData.get("currentPassword"),
    newPassword: formData.get("newPassword"),
    confirmPassword: formData.get("confirmPassword"),
  });
  if (!parsed.success) {
    const flat = parsed.error.flatten().fieldErrors;
    return {
      error: "Vui lòng kiểm tra lại các ô bên dưới.",
      fieldErrors: { currentPassword: flat.currentPassword?.[0], newPassword: flat.newPassword?.[0], confirmPassword: flat.confirmPassword?.[0] },
    };
  }
  const result = await apiSend<{ changed: true; token: string; expiresAt: string }>("POST", "/auth/change-password", {
    currentPassword: parsed.data.currentPassword,
    newPassword: parsed.data.newPassword,
  });
  if (!result.ok) {
    switch (result.code) {
      case "INVALID_PASSWORD":
        return {
          error: "Mật khẩu hiện tại chưa đúng.",
          fieldErrors: {
            // Người tới được đây đã biết mật khẩu → nói thêm khả năng "vừa bị vô hiệu" không thành kẽ dò
            currentPassword:
              "Nhập đúng mật khẩu vừa dùng để đăng nhập. Chắc chắn đúng mà vẫn báo sai: mật khẩu được cấp có thể vừa bị vô hiệu — báo người đã cấp tài khoản Ntt.site.",
          },
        };
      case "WEAK_PASSWORD":
        return { error: result.error, fieldErrors: { newPassword: result.error } };
      case "UNAUTHENTICATED":
        return { error: "Phiên đổi mật khẩu đã hết hạn (30 phút). Hãy đăng nhập lại." };
      case "ACCOUNT_LOCKED":
      case "PASSWORD_CHANGED":
        return { error: result.error };
      case "BACKEND_TIMEOUT":
        return { error: PASSWORD_UNSURE };
      default:
        return { error: "Chưa đổi được mật khẩu. Vui lòng thử lại." };
    }
  }
  await setSessionCookies(result.data.token, user.role, result.data.expiresAt);
  redirect(ROLE_HOME[user.role]);
}
