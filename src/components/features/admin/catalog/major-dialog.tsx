"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Pencil } from "lucide-react";
import { useState, useTransition } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { FormError, FormField } from "@/components/features/admin/form-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { updateMajorAction } from "@/server/actions/catalog";
import type { MajorAdminRow } from "@/server/services/catalog-admin.service";
import { majorUpdateSchema, type MajorUpdateInput } from "@/validations/user";

const NONE = "__none__";

/** Sửa ngành: tên, tên tiếng Anh, khoa quản lý (trang Khoa/Viện công khai hiển thị ngành theo khoa). */
export function MajorDialog({ major, faculties }: { major: MajorAdminRow; faculties: { id: string; name: string }[] }) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const defaults: MajorUpdateInput = { name: major.name, nameEn: major.nameEn, facultyId: major.facultyId };
  const form = useForm<MajorUpdateInput>({ resolver: zodResolver(majorUpdateSchema), defaultValues: defaults });
  const items = [{ value: NONE, label: "— Chưa gán khoa —" }, ...faculties.map((f) => ({ value: f.id, label: f.name }))];
  const onSubmit = form.handleSubmit((values) =>
    startTransition(async () => {
      const res = await updateMajorAction(major.id, values);
      if (!res.ok) return form.setError("root", { message: res.error });
      toast.success("Đã cập nhật ngành", { description: `${major.code} — trang công khai đã cập nhật.` });
      setOpen(false);
    }),
  );
  return (
    <Dialog open={open} onOpenChange={(n) => (setOpen(n), n && form.reset(defaults))}>
      <DialogTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`Sửa ngành ${major.code}`} />}>
        <Pencil aria-hidden="true" />
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Sửa ngành {major.code}</DialogTitle>
          <DialogDescription>Mã ngành theo danh mục của Bộ GD&ĐT — không sửa được.</DialogDescription>
        </DialogHeader>
        <form id={`major-${major.id}`} onSubmit={onSubmit} className="grid gap-4" noValidate>
          <FormField label="Tên ngành" htmlFor="name" error={form.formState.errors.name?.message}>
            <Input id="name" {...form.register("name")} />
          </FormField>
          <FormField label="Tên tiếng Anh" htmlFor="nameEn">
            <Input id="nameEn" {...form.register("nameEn")} />
          </FormField>
          <FormField label="Khoa quản lý" htmlFor="facultyId" error={form.formState.errors.facultyId?.message}>
            <Controller
              name="facultyId"
              control={form.control}
              render={({ field }) => (
                <Select items={items} value={field.value ?? NONE} onValueChange={(v) => field.onChange(v && v !== NONE ? v : null)}>
                  <SelectTrigger id="facultyId" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {items.map((i) => (
                      <SelectItem key={i.value} value={i.value}>
                        {i.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </FormField>
          <FormError message={form.formState.errors.root?.message} />
        </form>
        <DialogFooter>
          <Button type="submit" form={`major-${major.id}`} disabled={pending}>
            {pending ? "Đang lưu…" : "Lưu thay đổi"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
