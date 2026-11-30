"use client";

import { Plus, Trash2 } from "lucide-react";
import { Controller, useFieldArray, type Control, type FieldErrors, type UseFormRegister } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MAX_PERIOD_PER_DAY } from "@/lib/constants";
import { DAY_OPTIONS, type ClassSectionInput } from "@/validations/class-section";

const DAY_ITEMS = DAY_OPTIONS.map((d) => ({ value: String(d.value), label: d.label }));

/**
 * Trình nhập lịch học (T1.15): mỗi dòng 1 buổi — thứ · tiết bắt đầu–kết thúc · tuần · phòng.
 * Ô "Tuần" nhập chữ ("1-15", "1-8, 10-15"); schema tự chuyển thành mảng và chặn 2 buổi trùng nhau.
 */
export function ScheduleEditor({
  control,
  register,
  errors,
}: {
  control: Control<ClassSectionInput>;
  register: UseFormRegister<ClassSectionInput>;
  errors: FieldErrors<ClassSectionInput>;
}) {
  const { fields, append, remove } = useFieldArray({ control, name: "schedule" });

  return (
    <fieldset className="grid gap-3">
      <legend className="mb-1 text-sm font-medium">Lịch học</legend>
      {fields.map((field, i) => {
        const err = errors.schedule?.[i];
        const message = err?.message ?? err?.dayOfWeek?.message ?? err?.startPeriod?.message ?? err?.endPeriod?.message ?? err?.weeks?.message ?? err?.room?.message;
        return (
          <div key={field.id} className="rounded-lg border bg-surface-muted/50 p-3">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-[7.5rem_4.5rem_4.5rem_1fr_6rem_auto] sm:items-end">
              <div className="col-span-2 grid gap-1 sm:col-span-1">
                <span className="text-xs text-muted-foreground" id={`day-${i}`}>Thứ</span>
                <Controller
                  name={`schedule.${i}.dayOfWeek`}
                  control={control}
                  render={({ field: f }) => (
                    <Select items={DAY_ITEMS} value={String(f.value)} onValueChange={(v) => f.onChange(Number(v))}>
                      <SelectTrigger className="w-full" aria-labelledby={`day-${i}`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {DAY_ITEMS.map((d) => (
                          <SelectItem key={d.value} value={d.value}>
                            {d.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </div>
              <label className="grid gap-1">
                <span className="text-xs text-muted-foreground">Từ tiết</span>
                <Input type="number" min={1} max={MAX_PERIOD_PER_DAY} inputMode="numeric" {...register(`schedule.${i}.startPeriod`, { valueAsNumber: true })} />
              </label>
              <label className="grid gap-1">
                <span className="text-xs text-muted-foreground">Đến tiết</span>
                <Input type="number" min={1} max={MAX_PERIOD_PER_DAY} inputMode="numeric" {...register(`schedule.${i}.endPeriod`, { valueAsNumber: true })} />
              </label>
              <label className="grid gap-1">
                <span className="text-xs text-muted-foreground">Tuần học</span>
                <Input placeholder="1-15" {...register(`schedule.${i}.weeks`)} />
              </label>
              <label className="grid gap-1">
                <span className="text-xs text-muted-foreground">Phòng</span>
                <Input placeholder="A.101" {...register(`schedule.${i}.room`)} />
              </label>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="justify-self-end text-destructive hover:text-destructive"
                onClick={() => remove(i)}
                disabled={fields.length === 1}
                aria-label={`Xóa buổi ${i + 1}`}
              >
                <Trash2 className="size-4" aria-hidden="true" />
              </Button>
            </div>
            {message && <p className="mt-2 text-sm text-destructive">{message}</p>}
          </div>
        );
      })}
      {errors.schedule?.message && <p className="text-sm text-destructive">{errors.schedule.message}</p>}
      {errors.schedule?.root?.message && <p className="text-sm text-destructive">{errors.schedule.root.message}</p>}
      <Button
        type="button"
        variant="outline"
        className="justify-self-start"
        onClick={() => append({ dayOfWeek: 2, startPeriod: 1, endPeriod: 3, weeks: "1-15", room: "" })}
        disabled={fields.length >= 7}
      >
        <Plus className="size-4" aria-hidden="true" />
        Thêm buổi
      </Button>
    </fieldset>
  );
}
