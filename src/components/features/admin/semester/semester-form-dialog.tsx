"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Pencil, Plus } from "lucide-react";
import { useState, useTransition } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { FormError, FormField, nativeInputClass } from "@/components/features/admin/form-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toDateInputVN } from "@/lib/datetime";
import { saveSemesterAction } from "@/server/actions/semester";
import type { SemesterRow } from "@/server/services/semester.service";
import { formatVndPlain } from "@/lib/tuition";
import { defaultSemesterName, semesterCode, semesterFormSchema, type SemesterFormValues, type SemesterInput } from "@/validations/semester";

const TERM_ITEMS = [
  { value: "1", label: "Học kỳ 1" },
  { value: "2", label: "Học kỳ 2" },
  { value: "3", label: "Học kỳ hè" },
];

/** Hộp thoại tạo/sửa học kỳ — theo MẪU course-form-dialog.tsx. */
export function SemesterFormDialog({ semester }: { semester?: SemesterRow }) {
  const isEdit = Boolean(semester);
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const year = new Date().getFullYear();

  // Ô đơn giá là Ô CHỮ ("1.250.000"); form luôn gửi ĐỦ 2 khóa học phí (bỏ trống = null = xóa giá) — Gđ 14
  const defaultValues: SemesterFormValues = semester
    ? {
        academicYear: semester.academicYear,
        term: semester.term,
        name: semester.name,
        startDate: toDateInputVN(new Date(semester.startDate)),
        endDate: toDateInputVN(new Date(semester.endDate)),
        minCredits: semester.minCredits,
        maxCredits: semester.maxCredits,
        isCurrent: semester.isCurrent,
        tuitionPerCredit: semester.tuitionPerCredit === undefined ? "" : formatVndPlain(semester.tuitionPerCredit),
        tuitionDueDate: semester.tuitionDueAt ? toDateInputVN(new Date(semester.tuitionDueAt)) : "",
      }
    : {
        academicYear: `${year}-${year + 1}`,
        term: 1,
        name: "",
        startDate: "",
        endDate: "",
        minCredits: 14,
        maxCredits: 25,
        isCurrent: false,
        tuitionPerCredit: "",
        tuitionDueDate: "",
      };

  const form = useForm<SemesterFormValues, unknown, SemesterInput>({ resolver: zodResolver(semesterFormSchema), defaultValues });
  const { register, control, handleSubmit, formState, setError, reset } = form;
  const errors = formState.errors;
  const [academicYear, term] = useWatch({ control, name: ["academicYear", "term"] });

  const onSubmit = handleSubmit((values) => {
    startTransition(async () => {
      const result = await saveSemesterAction(semester?.id ?? null, values);
      if (!result.ok) {
        setError("root", { message: result.error });
        return;
      }
      toast.success(isEdit ? "Đã cập nhật học kỳ" : "Đã thêm học kỳ", { description: semesterCode(values.academicYear, values.term) });
      setOpen(false);
      if (!isEdit) reset();
    });
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) reset(defaultValues);
      }}
    >
      <DialogTrigger render={isEdit ? <Button variant="ghost" size="icon-sm" aria-label={`Sửa học kỳ ${semester?.code}`} /> : <Button />}>
        {isEdit ? <Pencil aria-hidden="true" /> : (<><Plus aria-hidden="true" /> Thêm học kỳ</>)}
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{isEdit ? `Sửa học kỳ ${semester?.code}` : "Thêm học kỳ"}</DialogTitle>
          <DialogDescription>
            Mã học kỳ tự tạo từ năm học và kỳ: <span className="font-mono">{semesterCode(academicYear || "____-____", term)}</span>
          </DialogDescription>
        </DialogHeader>

        <form id="semester-form" onSubmit={onSubmit} className="grid gap-4" noValidate>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Năm học" htmlFor="academicYear" error={errors.academicYear?.message}>
              <Input id="academicYear" placeholder="2026-2027" aria-invalid={Boolean(errors.academicYear)} {...register("academicYear")} />
            </FormField>
            <FormField label="Kỳ" htmlFor="term" error={errors.term?.message}>
              <Controller
                name="term"
                control={control}
                render={({ field }) => (
                  <Select items={TERM_ITEMS} value={String(field.value)} onValueChange={(v) => field.onChange(Number(v))}>
                    <SelectTrigger id="term" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {TERM_ITEMS.map((t) => (
                        <SelectItem key={t.value} value={t.value}>
                          {t.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </FormField>
          </div>

          <FormField label="Tên hiển thị" htmlFor="name" error={errors.name?.message} hint="Để trống sẽ tự đặt tên.">
            <Input id="name" placeholder={defaultSemesterName(academicYear || "2026-2027", term)} {...register("name")} />
          </FormField>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Ngày bắt đầu" htmlFor="startDate" error={errors.startDate?.message}>
              <input id="startDate" type="date" className={nativeInputClass} aria-invalid={Boolean(errors.startDate)} {...register("startDate")} />
            </FormField>
            <FormField label="Ngày kết thúc" htmlFor="endDate" error={errors.endDate?.message}>
              <input id="endDate" type="date" className={nativeInputClass} aria-invalid={Boolean(errors.endDate)} {...register("endDate")} />
            </FormField>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Tín chỉ tối thiểu" htmlFor="minCredits" error={errors.minCredits?.message} hint="Dưới mức này: chỉ cảnh báo.">
              <Input id="minCredits" type="number" inputMode="numeric" min={0} max={60} aria-invalid={Boolean(errors.minCredits)} {...register("minCredits", { valueAsNumber: true })} />
            </FormField>
            <FormField label="Tín chỉ tối đa" htmlFor="maxCredits" error={errors.maxCredits?.message} hint="Vượt mức này: chặn đăng ký.">
              <Input id="maxCredits" type="number" inputMode="numeric" min={1} max={60} aria-invalid={Boolean(errors.maxCredits)} {...register("maxCredits", { valueAsNumber: true })} />
            </FormField>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label="Đơn giá 1 tín chỉ (đồng)"
              htmlFor="tuitionPerCredit"
              error={errors.tuitionPerCredit?.message}
              hint="Để trống nếu chưa công bố — sinh viên thấy học phí tạm tính khi đăng ký."
            >
              <Input
                id="tuitionPerCredit"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                placeholder="1.000.000"
                aria-invalid={Boolean(errors.tuitionPerCredit)}
                {...register("tuitionPerCredit")}
              />
            </FormField>
            <FormField label="Hạn nộp học phí" htmlFor="tuitionDueDate" error={errors.tuitionDueDate?.message} hint="Tính đến hết ngày (giờ Việt Nam).">
              <input id="tuitionDueDate" type="date" className={nativeInputClass} aria-invalid={Boolean(errors.tuitionDueDate)} {...register("tuitionDueDate")} />
            </FormField>
          </div>

          <label className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 hover:bg-surface-muted">
            <input type="checkbox" className="mt-0.5 size-4 accent-primary" {...register("isCurrent")} />
            <span className="text-sm">
              <span className="font-medium">Đặt làm học kỳ hiện tại</span>
              <span className="block text-muted-foreground">Chỉ 1 học kỳ hiện tại — học kỳ đang là hiện tại sẽ tự bỏ cờ.</span>
            </span>
          </label>

          <FormError message={errors.root?.message} />
        </form>

        <DialogFooter>
          <Button type="submit" form="semester-form" disabled={pending}>
            {pending ? "Đang lưu…" : isEdit ? "Lưu thay đổi" : "Thêm học kỳ"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
