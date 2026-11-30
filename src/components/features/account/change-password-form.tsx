"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { KeyRound } from "lucide-react";
import { useTransition } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { FormError, FormField } from "@/components/features/admin/form-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { changePasswordAction } from "@/server/actions/auth";
import { changePasswordSchema, type ChangePasswordInput } from "@/validations/auth";

/** Đổi mật khẩu: kiểm tra phía client (cùng schema) → Server Action; thành công → các thiết bị khác bị đăng xuất. */
export function ChangePasswordForm() {
  const [pending, startTransition] = useTransition();
  const form = useForm<ChangePasswordInput>({ resolver: zodResolver(changePasswordSchema), defaultValues: { currentPassword: "", newPassword: "", confirmPassword: "" } });
  const { errors } = form.formState;
  const onSubmit = form.handleSubmit((values) =>
    startTransition(async () => {
      const res = await changePasswordAction(values);
      if (!res.ok) {
        if (res.code === "INVALID_PASSWORD") form.setError("currentPassword", { message: res.error });
        else if (res.code === "WEAK_PASSWORD") form.setError("newPassword", { message: res.error });
        else form.setError("root", { message: res.error });
        return;
      }
      form.reset();
      toast.success("Đã đổi mật khẩu", { description: "Các thiết bị khác đã bị đăng xuất." });
    }),
  );
  return (
    // method="post" (T11.03): Enter TRƯỚC khi React chạy là gửi form kiểu GET mặc định → 2 mật khẩu nằm trên URL
    <form method="post" onSubmit={onSubmit} className="grid max-w-md gap-4" noValidate>
      <FormField label="Mật khẩu hiện tại" htmlFor="currentPassword" error={errors.currentPassword?.message}>
        <Input id="currentPassword" type="password" autoComplete="current-password" aria-invalid={Boolean(errors.currentPassword)} {...form.register("currentPassword")} />
      </FormField>
      <FormField label="Mật khẩu mới" htmlFor="newPassword" error={errors.newPassword?.message} hint="Tối thiểu 8 ký tự, có cả chữ và số.">
        <Input id="newPassword" type="password" autoComplete="new-password" aria-invalid={Boolean(errors.newPassword)} {...form.register("newPassword")} />
      </FormField>
      <FormField label="Nhập lại mật khẩu mới" htmlFor="confirmPassword" error={errors.confirmPassword?.message}>
        <Input id="confirmPassword" type="password" autoComplete="new-password" aria-invalid={Boolean(errors.confirmPassword)} {...form.register("confirmPassword")} />
      </FormField>
      <FormError message={errors.root?.message} />
      <Button type="submit" disabled={pending} className="justify-self-start">
        <KeyRound className="size-4" aria-hidden="true" /> {pending ? "Đang đổi…" : "Đổi mật khẩu"}
      </Button>
    </form>
  );
}
