"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Pencil, Plus } from "lucide-react";
import { useMemo, useState, useTransition } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { FormError, FormField, nativeInputClass } from "@/components/features/admin/form-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toDateTimeInputVN } from "@/lib/datetime";
import { saveRegistrationPeriodAction } from "@/server/actions/registration-period";
import type { MajorOption, RegistrationPeriodRow } from "@/server/services/registration-period.service";
import type { SemesterOption } from "@/server/services/semester.service";
import { registrationPeriodInputSchema, type RegistrationPeriodInput } from "@/validations/registration-period";

/** Hộp thoại tạo/sửa đợt đăng ký — theo MẪU course-form-dialog.tsx. Giờ nhập là GIỜ VIỆT NAM. */
export function PeriodFormDialog({
  period,
  semesterOptions,
  majorOptions,
  cohortOptions,
  defaultSemesterId,
}: {
  period?: RegistrationPeriodRow;
  semesterOptions: SemesterOption[];
  majorOptions: MajorOption[];
  cohortOptions: number[];
  defaultSemesterId: string;
}) {
  const isEdit = Boolean(period);
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [majorFilter, setMajorFilter] = useState("");

  const defaultValues: RegistrationPeriodInput = period
    ? {
        semesterId: period.semesterId,
        name: period.name,
        openAt: toDateTimeInputVN(new Date(period.openAt)),
        closeAt: toDateTimeInputVN(new Date(period.closeAt)),
        cancelDeadline: period.cancelDeadline ? toDateTimeInputVN(new Date(period.cancelDeadline)) : "",
        targetCohorts: period.targetCohorts,
        targetMajorIds: period.targetMajorIds,
      }
    : { semesterId: defaultSemesterId, name: "", openAt: "", closeAt: "", cancelDeadline: "", targetCohorts: [], targetMajorIds: [] };

  const form = useForm<RegistrationPeriodInput>({ resolver: zodResolver(registrationPeriodInputSchema), defaultValues });
  const { register, control, handleSubmit, formState, setError, reset } = form;
  const errors = formState.errors;
  const semesterItems = semesterOptions.map((s) => ({ value: s.id, label: `${s.code}${s.isCurrent ? " (hiện tại)" : ""}` }));
  const visibleMajors = useMemo(() => {
    const q = majorFilter.trim().toLowerCase();
    return majorOptions.filter((m) => !q || m.name.toLowerCase().includes(q) || m.code.includes(q));
  }, [majorOptions, majorFilter]);

  const onSubmit = handleSubmit((values) => {
    startTransition(async () => {
      const result = await saveRegistrationPeriodAction(period?.id ?? null, values);
      if (!result.ok) {
        setError("root", { message: result.error });
        return;
      }
      toast.success(isEdit ? "Đã cập nhật đợt đăng ký" : "Đã tạo đợt đăng ký", { description: values.name });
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
      <DialogTrigger render={isEdit ? <Button variant="ghost" size="icon-sm" aria-label={`Sửa ${period?.name}`} /> : <Button data-guide="dot.tao" />}>
        {isEdit ? <Pencil aria-hidden="true" /> : (<><Plus aria-hidden="true" /> Tạo đợt đăng ký</>)}
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Sửa đợt đăng ký" : "Tạo đợt đăng ký"}</DialogTitle>
          <DialogDescription>Thời điểm tính theo giờ Việt Nam. Sinh viên chỉ đăng ký được trong khoảng [mở, đóng).</DialogDescription>
        </DialogHeader>

        <form id="period-form" onSubmit={onSubmit} className="grid gap-4" noValidate>
          <div className="grid gap-4 sm:grid-cols-[12rem_1fr]">
            <FormField label="Học kỳ" htmlFor="semesterId" error={errors.semesterId?.message}>
              <Controller
                name="semesterId"
                control={control}
                render={({ field }) => (
                  <Select items={semesterItems} value={field.value || null} onValueChange={(v) => field.onChange(v ?? "")}>
                    <SelectTrigger id="semesterId" className="w-full">
                      <SelectValue placeholder="— Chọn —" />
                    </SelectTrigger>
                    <SelectContent>
                      {semesterItems.map((s) => (
                        <SelectItem key={s.value} value={s.value}>
                          {s.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </FormField>
            <FormField label="Tên đợt" htmlFor="name" error={errors.name?.message}>
              <Input id="name" placeholder="Đợt 1 — đăng ký học phần HK2" aria-invalid={Boolean(errors.name)} {...register("name")} />
            </FormField>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <FormField label="Mở lúc" htmlFor="openAt" error={errors.openAt?.message}>
              <input id="openAt" type="datetime-local" className={nativeInputClass} aria-invalid={Boolean(errors.openAt)} {...register("openAt")} />
            </FormField>
            <FormField label="Đóng lúc" htmlFor="closeAt" error={errors.closeAt?.message}>
              <input id="closeAt" type="datetime-local" className={nativeInputClass} aria-invalid={Boolean(errors.closeAt)} {...register("closeAt")} />
            </FormField>
            <FormField label="Hạn hủy" htmlFor="cancelDeadline" error={errors.cancelDeadline?.message} hint="Trống = bằng giờ đóng.">
              <input id="cancelDeadline" type="datetime-local" className={nativeInputClass} {...register("cancelDeadline")} />
            </FormField>
          </div>

          <Controller
            name="targetCohorts"
            control={control}
            render={({ field }) => (
              <fieldset className="grid gap-2">
                <legend className="mb-1 text-sm font-medium">Khóa được đăng ký <span className="font-normal text-muted-foreground">(không chọn = tất cả)</span></legend>
                <div className="flex flex-wrap gap-2">
                  {cohortOptions.map((c) => {
                    const checked = field.value.includes(c);
                    return (
                      <label key={c} className="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary-subtle">
                        <input type="checkbox" className="size-4 accent-primary" checked={checked} onChange={() => field.onChange(checked ? field.value.filter((x) => x !== c) : [...field.value, c])} />
                        Khóa {c}
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            )}
          />

          <Controller
            name="targetMajorIds"
            control={control}
            render={({ field }) => {
              const selected = new Set(field.value);
              return (
                <fieldset className="grid gap-2">
                  <legend className="mb-1 text-sm font-medium">
                    Ngành được đăng ký <span className="font-normal text-muted-foreground">(không chọn = tất cả · đã chọn {selected.size})</span>
                  </legend>
                  <Input placeholder="Lọc theo tên hoặc mã ngành…" value={majorFilter} onChange={(e) => setMajorFilter(e.target.value)} aria-label="Lọc ngành" />
                  <div className="max-h-44 overflow-y-auto rounded-lg border bg-card p-1">
                    {visibleMajors.map((m) => (
                      <label key={m.id} className="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-sm hover:bg-muted">
                        <input
                          type="checkbox"
                          className="size-4 accent-primary"
                          checked={selected.has(m.id)}
                          onChange={() => field.onChange(selected.has(m.id) ? field.value.filter((x) => x !== m.id) : [...field.value, m.id])}
                        />
                        <span className="font-mono text-xs text-muted-foreground">{m.code}</span>
                        <span className="truncate">{m.name}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              );
            }}
          />

          <FormError message={errors.root?.message} />
        </form>

        <DialogFooter>
          <Button type="submit" form="period-form" disabled={pending}>
            {pending ? "Đang lưu…" : isEdit ? "Lưu thay đổi" : "Tạo đợt"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
