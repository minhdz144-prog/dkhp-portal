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
import { toDateTimeInputVN } from "@/lib/datetime";
import { savePreferencePeriodAction } from "@/server/actions/allocation";
import type { PreferencePeriodRow } from "@/server/services/allocation.service";
import type { MajorOption } from "@/server/services/registration-period.service";
import { preferencePeriodInputSchema, type PreferencePeriodInput } from "@/validations/preference-period";

/**
 * Hộp thoại tạo/sửa ĐỢT NGUYỆN VỌNG (Gđ 12) — CHÉP mẫu hộp thoại đợt đăng ký (không dùng chung: giữ nguyên video + E2E cũ).
 * Chỉ cho học kỳ HIỆN TẠI (chỉ đọc). Giờ nhập là GIỜ VIỆT NAM. Trùng đợt trực tiếp cùng đối tượng (`FCFS_OVERLAP`) báo ở ô thời gian.
 */
export function PreferencePeriodFormDialog({
  period,
  semester,
  majorOptions,
  cohortOptions,
}: {
  period?: PreferencePeriodRow;
  semester: { id: string; code: string };
  majorOptions: MajorOption[];
  cohortOptions: number[];
}) {
  const isEdit = Boolean(period);
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [majorFilter, setMajorFilter] = useState("");

  const defaultValues: PreferencePeriodInput = period
    ? {
        semesterId: period.semesterId,
        name: period.name,
        openAt: toDateTimeInputVN(new Date(period.openAt)),
        closeAt: toDateTimeInputVN(new Date(period.closeAt)),
        targetCohorts: period.targetCohorts,
        targetMajorIds: period.targetMajorIds,
        priority: period.priority,
        maxCourses: period.maxCourses,
      }
    : { semesterId: semester.id, name: "", openAt: "", closeAt: "", targetCohorts: [], targetMajorIds: [], priority: "cohort", maxCourses: 10 };

  const form = useForm<PreferencePeriodInput>({ resolver: zodResolver(preferencePeriodInputSchema), defaultValues });
  const { register, control, handleSubmit, formState, setError, reset } = form;
  const errors = formState.errors;
  const visibleMajors = useMemo(() => {
    const q = majorFilter.trim().toLowerCase();
    return majorOptions.filter((m) => !q || m.name.toLowerCase().includes(q) || m.code.includes(q));
  }, [majorOptions, majorFilter]);

  const onSubmit = handleSubmit((values) => {
    startTransition(async () => {
      const result = await savePreferencePeriodAction(period?.id ?? null, values);
      if (!result.ok) {
        setError(result.code === "FCFS_OVERLAP" ? "openAt" : "root", { message: result.error });
        return;
      }
      toast.success(isEdit ? "Đã cập nhật đợt nguyện vọng" : "Đã tạo đợt nguyện vọng", { description: values.name });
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
      <DialogTrigger render={isEdit ? <Button variant="ghost" size="icon-sm" aria-label={`Sửa ${period?.name}`} /> : <Button />}>
        {isEdit ? <Pencil aria-hidden="true" /> : (<><Plus aria-hidden="true" /> Tạo đợt nguyện vọng</>)}
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Sửa đợt nguyện vọng" : "Tạo đợt nguyện vọng"}</DialogTitle>
          <DialogDescription>
            Học kỳ {semester.code} (học kỳ hiện tại). Giờ Việt Nam; sinh viên nộp nguyện vọng trong khoảng [mở, đóng). Không được trùng
            đợt đăng ký trực tiếp của cùng đối tượng.
          </DialogDescription>
        </DialogHeader>

        <form id="preference-period-form" onSubmit={onSubmit} className="grid gap-4" noValidate>
          <FormField label="Tên đợt" htmlFor="pp-name" error={errors.name?.message}>
            <Input id="pp-name" placeholder="Đợt nguyện vọng HK2 2026–2027" aria-invalid={Boolean(errors.name)} {...register("name")} />
          </FormField>

          <div className="grid gap-4 sm:grid-cols-3">
            <FormField label="Mở lúc" htmlFor="pp-openAt" error={errors.openAt?.message}>
              <input id="pp-openAt" type="datetime-local" className={nativeInputClass} aria-invalid={Boolean(errors.openAt)} {...register("openAt")} />
            </FormField>
            <FormField label="Đóng lúc" htmlFor="pp-closeAt" error={errors.closeAt?.message}>
              <input id="pp-closeAt" type="datetime-local" className={nativeInputClass} aria-invalid={Boolean(errors.closeAt)} {...register("closeAt")} />
            </FormField>
            <FormField label="Số học phần tối đa" htmlFor="pp-max" error={errors.maxCourses?.message} hint="1–10 học phần mỗi nguyện vọng.">
              <input
                id="pp-max"
                type="number"
                min={1}
                max={10}
                className={nativeInputClass}
                aria-invalid={Boolean(errors.maxCourses)}
                {...register("maxCourses", { valueAsNumber: true })}
              />
            </FormField>
          </div>

          <Controller
            name="priority"
            control={control}
            render={({ field }) => (
              <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary-subtle">
                <input
                  type="checkbox"
                  className="mt-0.5 size-4 accent-primary"
                  checked={field.value === "cohort"}
                  onChange={(e) => field.onChange(e.target.checked ? "cohort" : "none")}
                />
                <span>
                  <span className="font-medium">Ưu tiên khóa cũ (năm cuối xếp trước)</span>
                  <span className="block text-xs text-muted-foreground">
                    Bốc thăm trong từng khóa; khóa nhỏ hơn (vào trường sớm hơn) chọn trước. Bỏ chọn = cả đợt bốc thăm chung.
                  </span>
                </span>
              </label>
            )}
          />

          <Controller
            name="targetCohorts"
            control={control}
            render={({ field }) => (
              <fieldset className="grid gap-2">
                <legend className="mb-1 text-sm font-medium">
                  Khóa được nộp <span className="font-normal text-muted-foreground">(không chọn = tất cả)</span>
                </legend>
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
                    Ngành được nộp <span className="font-normal text-muted-foreground">(không chọn = tất cả · đã chọn {selected.size})</span>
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
          <Button type="submit" form="preference-period-form" disabled={pending}>
            {pending ? "Đang lưu…" : isEdit ? "Lưu thay đổi" : "Tạo đợt"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
