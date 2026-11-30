"use server";

import { after } from "next/server";
import { apiSend } from "@/lib/api/server";
import { passwordResetEnabled } from "@/lib/features";
import { MAX_REQUEST_IDS, parseRequestIds } from "@/lib/password-reset-url";
import { resetConfirmSchema, resetRequestSchema } from "@/validations/password-reset";

/**
 * Quên mật khẩu (T11.04) — 2 Server Action MỎNG, không cần đăng nhập (RBAC không áp dụng), dùng với `useActionState`, chạy được
 * khi tắt JavaScript. Chống lạm dụng + chống dò tài khoản nằm ở backend; ở đây chỉ kiểm hình dạng và chuyển tiếp.
 *
 * Mail gửi trong `after()` — SAU khi đã trả lời → thời gian phản hồi bước 1 không cho biết tài khoản có email hay không.
 *
 * `ids`: mã yêu cầu mới nhất đứng đầu, kèm các mã trước (xem `password-reset-url.ts`); trả lại để trang vẫn ở bước 2 khi tắt
 * JavaScript.
 */

export type ResetRequestState = { ids?: string[]; username?: string; error?: string };
export type ResetConfirmState = {
  done?: boolean;
  ids?: string[];
  error?: string;
  fieldErrors?: Partial<Record<"code" | "newPassword" | "confirmPassword", string>>;
};

const OFF = "Tính năng quên mật khẩu đang tắt. Hãy báo người đã cấp tài khoản Ntt.site.";
const FAILED = "Hệ thống tạm thời không thực hiện được. Vui lòng thử lại sau ít phút.";
/** Hết giờ chờ máy chủ: mật khẩu có thể ĐÃ đổi — nói thật, không báo "không thực hiện được" (review L1). */
const UNSURE = "Máy chủ phản hồi chậm, chưa rõ mật khẩu đã đổi hay chưa. Hãy thử đăng nhập bằng mật khẩu mới; chưa được thì làm lại.";
const INVALID = "Mã chưa đúng hoặc đã hết hạn.";

/** Câu lỗi được phép hiện nguyên văn (backend soạn, không lộ gì về tài khoản). */
const SHOW = new Set(["RATE_LIMITED", "RESET_DISABLED", "RESET_INVALID", "WEAK_PASSWORD"]);
const friendly = (code: string | undefined, message: string) => (code && SHOW.has(code) ? message : FAILED);

export async function requestPasswordResetAction(_prev: ResetRequestState, formData: FormData): Promise<ResetRequestState> {
  if (!passwordResetEnabled()) return { error: OFF };
  const older = parseRequestIds(formData.get("previous"));
  const parsed = resetRequestSchema.safeParse({ username: formData.get("username") });
  if (!parsed.success) return { ids: older, error: parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ." };
  const { username } = parsed.data;
  const res = await apiSend<{ requestId: string }>("POST", "/auth/password-reset/request", { username, previous: older[0] ?? null });
  // Lỗi lúc "Gửi lại mã" → vẫn ở bước 2 với mã yêu cầu đang có (kể cả khi tắt JavaScript)
  if (!res.ok) return { ids: older, username: older.length > 0 ? username : undefined, error: friendly(res.code, res.error) };
  const { requestId } = res.data;
  // Gửi mail SAU phản hồi; lỗi chỉ ghi mã (không địa chỉ, không mã yêu cầu)
  after(async () => {
    const flushed = await apiSend("POST", "/auth/password-reset/flush", { requestId });
    if (!flushed.ok) console.error("[password-reset] flush", flushed.code);
  });
  return { ids: [requestId, ...older].slice(0, MAX_REQUEST_IDS), username };
}

export async function confirmPasswordResetAction(_prev: ResetConfirmState, formData: FormData): Promise<ResetConfirmState> {
  if (!passwordResetEnabled()) return { error: OFF };
  const ids = parseRequestIds(formData.get("requestIds"));
  if (ids.length === 0) return { error: INVALID };
  const parsed = resetConfirmSchema.safeParse({
    code: formData.get("code"),
    newPassword: formData.get("newPassword"),
    confirmPassword: formData.get("confirmPassword"),
  });
  if (!parsed.success) {
    const flat = parsed.error.flatten().fieldErrors;
    return {
      ids,
      error: "Vui lòng kiểm tra lại các ô bên dưới.",
      fieldErrors: { code: flat.code?.[0], newPassword: flat.newPassword?.[0], confirmPassword: flat.confirmPassword?.[0] },
    };
  }
  const { code, newPassword } = parsed.data;
  // Mã 8 số có thể thuộc mã yêu cầu TRƯỚC (lượt "Gửi lại mã" bị chặn hạn mức / thư không đi) → thử lần lượt, mới nhất trước.
  // Mỗi mã vẫn ≤ 5 lần thử ở backend; chỉ đi tiếp khi "mã chưa đúng" (đã đúng mã mà mật khẩu yếu / bị chặn IP thì dừng).
  for (const requestId of ids) {
    const res = await apiSend<{ changed: true }>("POST", "/auth/password-reset/confirm", { requestId, code, newPassword });
    if (res.ok) return { done: true };
    if (res.code === "RESET_INVALID") continue;
    if (res.code === "BACKEND_TIMEOUT") return { ids, error: UNSURE };
    const error = friendly(res.code, res.error);
    return { ids, error, fieldErrors: res.code === "WEAK_PASSWORD" ? { newPassword: error } : undefined };
  }
  return { ids, error: INVALID };
}
