"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ContactRound } from "lucide-react";
import { useState, useTransition } from "react";
import { useForm, type Resolver } from "react-hook-form";
import { toast } from "sonner";
import { FormError, FormField, nativeInputClass } from "@/components/features/admin/form-field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { formatDateTimeVN, formatDateVN } from "@/lib/datetime";
import { getContactAction, updateContactAction } from "@/server/actions/user";
import type { Contact } from "@/server/services/user-admin.service";
import { contactSchema, type ContactInput } from "@/validations/user";

type Kind = "student" | "lecturer";

/** Trạng thái kích hoạt của tài khoản — chữ, không chỉ màu. */
function AccountStateLine({ contact }: { contact: Contact }) {
  const until = contact.expiresAt ? formatDateVN(new Date(contact.expiresAt)) : "";
  switch (contact.state) {
    case "pending":
      return (
        <p className="flex flex-wrap items-center gap-2">
          <Badge variant="warning">Chưa kích hoạt</Badge>
          <span className="text-muted-foreground">Mật khẩu lần đầu hết hạn {until}.</span>
        </p>
      );
    case "expired":
      return (
        <p className="flex flex-wrap items-center gap-2">
          <Badge variant="destructive">Hết hạn</Badge>
          <span className="text-muted-foreground">Mật khẩu lần đầu đã hết hạn {until} — hãy đặt lại mật khẩu.</span>
        </p>
      );
    case "voided":
      return (
        <p className="flex flex-wrap items-center gap-2">
          <Badge variant="destructive">Bị vô hiệu</Badge>
          <span className="text-muted-foreground">Mật khẩu lần đầu bị nhập sai 10 lần — hãy đặt lại mật khẩu.</span>
        </p>
      );
    default:
      return (
        <p className="flex flex-wrap items-center gap-2">
          <Badge variant="success">Đã kích hoạt</Badge>
          {contact.activatedAt && <span className="text-muted-foreground">Đổi mật khẩu lần đầu lúc {formatDateTimeVN(new Date(contact.activatedAt))}.</span>}
        </p>
      );
  }
}

/**
 * Email trường cấp + ngày sinh + trạng thái kích hoạt của 1 SV/GV (T11.03) — hộp thoại RIÊNG, tự đọc khi mở: danh sách không
 * mang 2 dữ liệu này, và form "Sửa" không có đường đọc email nên bấm Lưu ở đó sẽ xóa mất (red team #2).
 */
export function ContactDialog({ kind, id, username, emailDomains }: { kind: Kind; id: string; username: string; emailDomains: string[] }) {
  const [open, setOpen] = useState(false);
  const [contact, setContact] = useState<Contact | null>(null);
  const [loadError, setLoadError] = useState("");
  const [pending, startTransition] = useTransition();
  const form = useForm<ContactInput>({ resolver: zodResolver(contactSchema) as Resolver<ContactInput>, defaultValues: { email: "", dateOfBirth: null } });
  const { errors } = form.formState;

  const load = () =>
    startTransition(async () => {
      const res = await getContactAction(kind, id);
      if (!res.ok) return setLoadError(res.error);
      setContact(res.data);
      form.reset({ email: res.data.email ?? "", dateOfBirth: res.data.dateOfBirth });
    });

  const onSubmit = form.handleSubmit((values) =>
    startTransition(async () => {
      const res = await updateContactAction(kind, id, values);
      if (!res.ok) {
        if (res.code === "EMAIL_TAKEN" || res.code === "EMAIL_DOMAIN") form.setError("email", { message: res.error });
        else form.setError("root", { message: res.error });
        return;
      }
      toast.success(res.data.changed ? "Đã lưu email & ngày sinh" : "Không có gì thay đổi", { description: username });
      setOpen(false);
    }),
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) return;
        setContact(null);
        setLoadError("");
        form.clearErrors();
        load();
      }}
    >
      <DialogTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`Email và ngày sinh ${username}`} />}>
        <ContactRound aria-hidden="true" />
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Email &amp; ngày sinh {username}</DialogTitle>
          <DialogDescription>Không hiện ở danh sách; nhật ký chỉ ghi “có thay đổi”. Chủ tài khoản được báo khi lưu.</DialogDescription>
        </DialogHeader>
        {loadError ? (
          <FormError message={loadError} />
        ) : !contact ? (
          <p role="status" className="py-6 text-center text-muted-foreground">
            Đang tải…
          </p>
        ) : (
          <form id={`contact-${id}`} method="post" onSubmit={onSubmit} className="grid gap-4" noValidate>
            <AccountStateLine contact={contact} />
            <FormField
              label="Email trường cấp"
              htmlFor="contact-email"
              error={errors.email?.message}
              hint={emailDomains.length > 0 ? `Tên miền: ${emailDomains.join(", ")}. Để trống nếu chưa có.` : "Chưa cấu hình tên miền email — để trống."}
            >
              <Input id="contact-email" type="email" autoComplete="off" disabled={emailDomains.length === 0 && !contact.email} aria-invalid={Boolean(errors.email)} {...form.register("email")} />
            </FormField>
            <FormField label="Ngày sinh" htmlFor="contact-dob" error={errors.dateOfBirth?.message} hint="Đổi ngày sinh KHÔNG đổi mật khẩu — gõ sai lúc tạo thì sửa ở đây rồi đặt lại mật khẩu.">
              <input id="contact-dob" type="date" className={nativeInputClass} aria-invalid={Boolean(errors.dateOfBirth)} {...form.register("dateOfBirth", { setValueAs: (v: string | null) => v || null })} />
            </FormField>
            <FormError message={errors.root?.message} />
          </form>
        )}
        <DialogFooter>
          <Button type="submit" form={`contact-${id}`} disabled={pending || !contact}>
            {pending && contact ? "Đang lưu…" : "Lưu"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
