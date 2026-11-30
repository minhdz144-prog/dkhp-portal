import { z } from "zod";

/** Form đăng nhập — dùng chung cho client (React Hook Form) và server (Server Action). */
export const signInSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, "Vui lòng nhập mã sinh viên / mã giảng viên.")
    .max(32, "Mã đăng nhập quá dài."),
  password: z.string().min(1, "Vui lòng nhập mật khẩu.").max(128, "Mật khẩu quá dài."),
  /** trang muốn quay lại sau khi đăng nhập (đã kiểm tra an toàn ở server) */
  next: z.string().max(512).optional(),
});

export type SignInInput = z.infer<typeof signInSchema>;

/** Đổi mật khẩu (mọi vai trò). */
export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Nhập mật khẩu hiện tại."),
    newPassword: z
      .string()
      .min(8, "Mật khẩu mới tối thiểu 8 ký tự.")
      .max(128, "Mật khẩu quá dài.")
      .regex(/[A-Za-z]/, "Mật khẩu mới cần có chữ cái.")
      .regex(/\d/, "Mật khẩu mới cần có chữ số."),
    confirmPassword: z.string(),
  })
  .refine((v) => v.newPassword === v.confirmPassword, { message: "Nhập lại mật khẩu không khớp.", path: ["confirmPassword"] })
  .refine((v) => v.newPassword !== v.currentPassword, { message: "Mật khẩu mới phải khác mật khẩu hiện tại.", path: ["newPassword"] });

export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
