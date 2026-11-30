"use client";

import { AlertCircle, KeyRound } from "lucide-react";
import { zodResolver } from "@hookform/resolvers/zod";
import { startTransition, useActionState, type BaseSyntheticEvent } from "react";
import { useForm } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { changeInitialPasswordAction, signOutAction, type FirstPasswordState } from "@/server/actions/auth";
import { changePasswordSchema, type ChangePasswordInput } from "@/validations/auth";

const initialState: FirstPasswordState = {};

const FIELDS = [
  { name: "currentPassword", label: "Mật khẩu vừa dùng để đăng nhập", autoComplete: "current-password", hint: undefined },
  { name: "newPassword", label: "Mật khẩu mới", autoComplete: "new-password", hint: "Tối thiểu 8 ký tự, có cả chữ và số; không chứa ngày sinh hay mã đăng nhập của bạn." },
  { name: "confirmPassword", label: "Nhập lại mật khẩu mới", autoComplete: "new-password", hint: undefined },
] as const;

/**
 * Form đổi mật khẩu LẦN ĐẦU (T11.03). Cùng cách với form đăng nhập: `useActionState` + `<form action>` trên trang TĨNH HOÀN TOÀN
 * → tắt JavaScript vẫn hoàn tất được; React gửi POST nên mật khẩu không bao giờ nằm trên URL.
 */
export function FirstPasswordForm() {
  const [state, formAction, pending] = useActionState(changeInitialPasswordAction, initialState);
  const form = useForm<ChangePasswordInput>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { currentPassword: "", newPassword: "", confirmPassword: "" },
    // Báo lỗi khi GỬI (không phải khi rời ô): dòng lỗi chèn vào lúc nhấn chuột đẩy liên kết/nút bên dưới đi → mất cú bấm (E2E bắt được)
  });
  const { errors } = form.formState;

  const onValid = (_values: ChangePasswordInput, event?: BaseSyntheticEvent) => {
    const formEl = event?.target;
    if (!(formEl instanceof HTMLFormElement)) return;
    const data = new FormData(formEl);
    startTransition(() => formAction(data));
  };

  return (
    <div className="space-y-4">
      <form action={formAction} onSubmit={form.handleSubmit(onValid)} noValidate className="space-y-4">
        {state.error && (
          <div role="alert" className="flex gap-2.5 rounded-lg border border-destructive/30 bg-destructive/10 px-3.5 py-3 text-sm text-destructive">
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <p>{state.error}</p>
          </div>
        )}
        {FIELDS.map((f) => {
          const error = errors[f.name]?.message ?? state.fieldErrors?.[f.name];
          const describedBy = [f.hint ? `${f.name}-hint` : null, error ? `${f.name}-error` : null].filter(Boolean).join(" ") || undefined;
          return (
            <div key={f.name} className="space-y-2">
              <Label htmlFor={f.name}>{f.label}</Label>
              <Input id={f.name} type="password" autoComplete={f.autoComplete} aria-invalid={Boolean(error)} aria-describedby={describedBy} {...form.register(f.name)} />
              {f.hint && (
                <p id={`${f.name}-hint`} className="text-xs text-muted-foreground">
                  {f.hint}
                </p>
              )}
              {error && (
                <p id={`${f.name}-error`} className="text-sm text-destructive">
                  {error}
                </p>
              )}
            </div>
          );
        })}
        <Button type="submit" size="lg" className="w-full" disabled={pending}>
          <KeyRound className="size-4" aria-hidden="true" />
          {pending ? "Đang đổi…" : "Đổi mật khẩu và vào Ntt.site"}
        </Button>
      </form>
      <form action={signOutAction} className="flex flex-wrap items-center justify-center gap-x-1 text-sm text-muted-foreground">
        <span>Không phải tài khoản của bạn?</span>
        <Button type="submit" variant="ghost" size="sm">
          Đăng xuất
        </Button>
      </form>
    </div>
  );
}
