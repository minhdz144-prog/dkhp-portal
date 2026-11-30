"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, Eye, EyeOff, LogIn } from "lucide-react";
import Link from "next/link";
import { startTransition, useActionState, useState, useSyncExternalStore, type BaseSyntheticEvent } from "react";
import { useForm } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { signInAction, type SignInState } from "@/server/actions/auth";
import { signInSchema, type SignInInput } from "@/validations/auth";

const initialState: SignInState = { ok: false };
const policyLink =
  "rounded-sm underline-offset-2 hover:text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";
const noop = () => () => {};
/** `?next=` đọc ở TRÌNH DUYỆT (server render "") — form nằm trong khung tĩnh, không cần <Suspense> (T7.05). */
const readNext = () => new URLSearchParams(window.location.search).get("next")?.slice(0, 512) ?? "";

/**
 * Form đăng nhập:
 * - Kiểm tra phía client bằng React Hook Form + Zod (cùng schema với server) → báo lỗi ngay, không gửi request thừa.
 * - Gửi bằng Server Action qua `useActionState`; khi JavaScript chưa tải, `<form action>` vẫn gửi được
 *   (progressive enhancement). Server luôn validate lại.
 * - Lỗi server (sai thông tin, khóa tạm, quá nhiều lần) hiện trong vùng `role="alert"`.
 * - Form KHÔNG nằm trong <Suspense>: nội dung stream của Suspense cần JS mới hiện → tắt JS là không đăng nhập được
 *   (E2E `javaScriptEnabled: false` phát hiện ở T7.05). `next` đọc từ URL ở trình duyệt (ô ẩn, gửi qua FormData);
 *   đánh đổi: không JS (hoặc gửi trước khi hydrate) thì mất `?next=` → về trang chủ của vai trò — vẫn đăng nhập được.
 */
export function LoginForm({ passwordReset = false }: { passwordReset?: boolean }) {
  const next = useSyncExternalStore(noop, readNext, () => "");
  const [state, formAction, pending] = useActionState(signInAction, initialState);
  const [showPassword, setShowPassword] = useState(false);
  const form = useForm<SignInInput>({
    resolver: zodResolver(signInSchema),
    defaultValues: { username: "", password: "" },
    // Báo lỗi khi GỬI (không phải khi rời ô): dòng lỗi chèn vào lúc nhấn chuột đẩy liên kết/nút bên dưới đi → mất cú bấm (E2E bắt được)
  });
  const { errors } = form.formState;
  const usernameError = errors.username?.message ?? state.fieldErrors?.username;
  const passwordError = errors.password?.message ?? state.fieldErrors?.password;

  // Hợp lệ phía client → gửi chính form đó cho Server Action (handleSubmit đã chặn submit mặc định)
  const onValid = (_values: SignInInput, event?: BaseSyntheticEvent) => {
    const formEl = event?.target;
    if (!(formEl instanceof HTMLFormElement)) return;
    const data = new FormData(formEl);
    startTransition(() => formAction(data));
  };

  return (
    <div className="space-y-4">
      <form action={formAction} onSubmit={form.handleSubmit(onValid)} noValidate className="space-y-4">
        <input type="hidden" name="next" value={next} />

        {state.error && (
          <div
            role="alert"
            className="flex gap-2.5 rounded-lg border border-destructive/30 bg-destructive/10 px-3.5 py-3 text-sm text-destructive"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <p>{state.error}</p>
          </div>
        )}

        <div className="space-y-2">
          <Label htmlFor="username">Mã sinh viên / Mã giảng viên</Label>
          <Input
            id="username"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="Ví dụ: 2451010001"
            aria-invalid={Boolean(usernameError)}
            aria-describedby={usernameError ? "username-error" : undefined}
            {...form.register("username")}
          />
          {usernameError && (
            <p id="username-error" className="text-sm text-destructive">
              {usernameError}
            </p>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="password">Mật khẩu</Label>
          <div className="relative">
            <Input
              id="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              // Ẩn nút "hiện mật khẩu" CÓ SẴN của Edge (::-ms-reveal) — đã có nút riêng bên phải; thiếu dòng này Edge hiện
              // 2 con mắt chồng nhau (phát hiện khi quay video hướng dẫn, T8.01)
              className="pr-11 [&::-ms-reveal]:hidden"
              aria-invalid={Boolean(passwordError)}
              aria-describedby={passwordError ? "password-error" : undefined}
              {...form.register("password")}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="absolute top-1/2 right-1.5 -translate-y-1/2"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
              aria-pressed={showPassword}
            >
              {showPassword ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
            </Button>
          </div>
          {passwordError && (
            <p id="password-error" className="text-sm text-destructive">
              {passwordError}
            </p>
          )}
          {/* T11.04: chỉ khi tính năng bật (trang đăng nhập đọc công tắc lúc build). Đứng SAU ô mật khẩu: Tab từ ô mã tới thẳng ô mật khẩu */}
          {passwordReset && (
            <p className="text-right text-xs">
              <Link href="/quen-mat-khau" className={`${policyLink} text-primary`}>
                Quên mật khẩu?
              </Link>
            </p>
          )}
        </div>

        <Button type="submit" size="lg" className="w-full" disabled={pending}>
          <LogIn className="size-4" aria-hidden="true" />
          {pending ? "Đang đăng nhập…" : "Đăng nhập"}
        </Button>
      </form>

      {/* T7.07: thay hộp "Tài khoản demo" — nhắc 1 dòng để không ai gõ mật khẩu cổng của trường vào đây */}
      <p className="text-center text-xs text-balance text-muted-foreground">Dùng tài khoản Ntt.site được cấp, không dùng mật khẩu cổng của trường.</p>
      {/* T11.03: dòng TĨNH cho mọi người — mật khẩu lần đầu hết hạn / bị vô hiệu báo cùng câu với sai mật khẩu (không mã lỗi riêng) */}
      <p className="text-center text-xs text-balance text-muted-foreground">
        Mật khẩu lần đầu hết hạn sau 14 ngày hoặc nhập sai 10 lần — không vào được thì báo người đã cấp tài khoản Ntt.site.
      </p>
      {/* T9.04: cookie đăng nhập là thiết yếu — liên kết tới trang mô tả (form đăng nhập là nơi cookie đầu tiên được đặt) · T11.01: điều khoản */}
      <p className="flex flex-wrap justify-center gap-x-2 text-center text-xs text-muted-foreground">
        <Link href="/dieu-khoan" className={policyLink}>
          Điều khoản
        </Link>
        <span aria-hidden="true">·</span>
        <Link href="/quyen-rieng-tu" className={policyLink}>
          Quyền riêng tư &amp; cookie
        </Link>
      </p>
    </div>
  );
}
