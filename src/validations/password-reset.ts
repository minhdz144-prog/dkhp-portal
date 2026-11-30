import { z } from "zod";

/** Quên mật khẩu (T11.04) — dùng chung cho form (React Hook Form) và Server Action. */

export const resetRequestSchema = z.object({
  username: z.string().trim().min(3, "Vui lòng nhập mã sinh viên / mã giảng viên.").max(32, "Mã đăng nhập quá dài."),
});
export type ResetRequestInput = z.infer<typeof resetRequestSchema>;

/** Cùng luật mật khẩu với `changePasswordSchema`. */
export const resetConfirmSchema = z
  .object({
    code: z
      .string()
      .trim()
      .transform((v) => v.replace(/\s+/g, "")) // dán "1234 5678" vẫn nhận
      .pipe(z.string().regex(/^\d{8}$/, "Mã gồm 8 chữ số trong thư.")),
    newPassword: z
      .string()
      .min(8, "Mật khẩu mới tối thiểu 8 ký tự.")
      .max(128, "Mật khẩu quá dài.")
      .regex(/[A-Za-z]/, "Mật khẩu mới cần có chữ cái.")
      .regex(/\d/, "Mật khẩu mới cần có chữ số."),
    confirmPassword: z.string(),
  })
  .refine((v) => v.newPassword === v.confirmPassword, { message: "Nhập lại mật khẩu không khớp.", path: ["confirmPassword"] });
export type ResetConfirmInput = z.infer<typeof resetConfirmSchema>;

/** Mã yêu cầu do backend cấp (token urlsafe) — chỉ kiểm hình dạng. */
export const requestIdSchema = z.string().regex(/^[A-Za-z0-9_-]{20,128}$/);
