"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Pencil, Plus } from "lucide-react";
import { useState, useTransition } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { FormError, FormField } from "@/components/features/admin/form-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { saveClassSectionAction } from "@/server/actions/class-section";
import { formatWeeks } from "@/server/rules/schedule-conflict";
import type { ClassSectionRow, LecturerOption } from "@/server/services/class-section.service";
import type { CourseOption } from "@/server/services/course.service";
import type { SemesterOption } from "@/server/services/semester.service";
import { classSectionInputSchema, type ClassSectionData, type ClassSectionInput } from "@/validations/class-section";
import { ScheduleEditor } from "./schedule-editor";

const NO_LECTURER = "__none__";

/** Hộp thoại tạo/sửa lớp học phần — theo MẪU course-form-dialog.tsx + trình nhập lịch. */
export function ClassSectionFormDialog({
  section,
  defaultSemesterId,
  semesterOptions,
  courseOptions,
  lecturerOptions,
}: {
  section?: ClassSectionRow;
  defaultSemesterId: string;
  semesterOptions: SemesterOption[];
  courseOptions: CourseOption[];
  lecturerOptions: LecturerOption[];
}) {
  const isEdit = Boolean(section);
  const locked = Boolean(section && section.enrolledCount > 0); // đã có SV → không đổi học kỳ/học phần
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  const defaultValues: ClassSectionInput = section
    ? {
        semesterId: section.semesterId,
        courseId: section.courseId,
        code: section.code,
        lecturerId: section.lecturerId,
        capacity: section.capacity,
        minToOpen: section.minToOpen,
        schedule: section.schedule.map((s) => ({ ...s, weeks: formatWeeks(s.weeks).replaceAll("–", "-") })),
      }
    : {
        semesterId: defaultSemesterId,
        courseId: "",
        code: "",
        lecturerId: null,
        capacity: 40,
        minToOpen: 15,
        schedule: [{ dayOfWeek: 2, startPeriod: 1, endPeriod: 3, weeks: "1-15", room: "" }],
      };

  const form = useForm<ClassSectionInput, unknown, ClassSectionData>({ resolver: zodResolver(classSectionInputSchema), defaultValues });
  const { register, control, handleSubmit, formState, setError, reset, getValues, setValue } = form;
  const errors = formState.errors;

  const semesterItems = semesterOptions.map((s) => ({ value: s.id, label: `${s.code}${s.isCurrent ? " (hiện tại)" : ""}` }));
  const courseItems = courseOptions.map((c) => ({ value: c.id, label: `${c.code} — ${c.name}` }));
  const lecturerItems = [{ value: NO_LECTURER, label: "— Chưa phân công —" }, ...lecturerOptions.map((l) => ({ value: l.id, label: `${l.code} · ${l.name}` }))];

  const onSubmit = handleSubmit((values) => {
    startTransition(async () => {
      const result = await saveClassSectionAction(section?.id ?? null, values);
      if (!result.ok) {
        setError("root", { message: result.error });
        return;
      }
      toast.success(isEdit ? "Đã cập nhật lớp học phần" : "Đã mở lớp học phần", { description: values.code });
      setOpen(false);
      if (!isEdit) reset();
    });
  });

  const selectField = (
    name: "semesterId" | "courseId",
    items: { value: string; label: string }[],
    onPicked?: (value: string) => void,
  ) => (
    <Controller
      name={name}
      control={control}
      render={({ field }) => (
        <Select
          items={items}
          value={field.value || null}
          disabled={locked}
          onValueChange={(v) => {
            field.onChange(v ?? "");
            if (v) onPicked?.(v);
          }}
        >
          <SelectTrigger id={name} className="w-full" aria-invalid={Boolean(errors[name])}>
            <SelectValue placeholder="— Chọn —" />
          </SelectTrigger>
          <SelectContent>
            {items.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    />
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) reset(defaultValues);
      }}
    >
      <DialogTrigger render={isEdit ? <Button variant="ghost" size="icon-sm" aria-label={`Sửa lớp ${section?.code}`} /> : <Button />}>
        {isEdit ? <Pencil aria-hidden="true" /> : (<><Plus aria-hidden="true" /> Mở lớp học phần</>)}
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{isEdit ? `Sửa lớp ${section?.code}` : "Mở lớp học phần"}</DialogTitle>
          <DialogDescription>
            {locked
              ? `Lớp đã có ${section?.enrolledCount} sinh viên: không đổi được học kỳ/học phần, sĩ số tối đa không nhỏ hơn ${section?.enrolledCount}.`
              : "Hệ thống kiểm tra trùng giờ của giảng viên và phòng học khi lưu."}
          </DialogDescription>
        </DialogHeader>

        <form id="class-section-form" onSubmit={onSubmit} className="grid gap-4" noValidate>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Học kỳ" htmlFor="semesterId" error={errors.semesterId?.message}>
              {selectField("semesterId", semesterItems)}
            </FormField>
            <FormField label="Học phần" htmlFor="courseId" error={errors.courseId?.message}>
              {selectField("courseId", courseItems, (courseId) => {
                // Gợi ý mã lớp khi mở lớp mới: <mã học phần>-01
                const course = courseOptions.find((c) => c.id === courseId);
                if (course && !isEdit && !getValues("code").startsWith(`${course.code}-`)) setValue("code", `${course.code}-01`);
              })}
            </FormField>
          </div>

          <div className="grid gap-4 sm:grid-cols-[1fr_1fr_7rem_7rem]">
            <FormField label="Mã lớp" htmlFor="code" error={errors.code?.message}>
              <Input id="code" placeholder="IT2101-01" autoComplete="off" aria-invalid={Boolean(errors.code)} {...register("code")} />
            </FormField>
            <FormField label="Giảng viên" htmlFor="lecturerId" error={errors.lecturerId?.message}>
              <Controller
                name="lecturerId"
                control={control}
                render={({ field }) => (
                  <Select items={lecturerItems} value={field.value ?? NO_LECTURER} onValueChange={(v) => field.onChange(v && v !== NO_LECTURER ? v : null)}>
                    <SelectTrigger id="lecturerId" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {lecturerItems.map((l) => (
                        <SelectItem key={l.value} value={l.value}>
                          {l.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </FormField>
            <FormField label="Sĩ số tối đa" htmlFor="capacity" error={errors.capacity?.message}>
              <Input id="capacity" type="number" inputMode="numeric" min={section?.enrolledCount || 1} max={500} aria-invalid={Boolean(errors.capacity)} {...register("capacity", { valueAsNumber: true })} />
            </FormField>
            <FormField label="Tối thiểu mở lớp" htmlFor="minToOpen" error={errors.minToOpen?.message}>
              <Input id="minToOpen" type="number" inputMode="numeric" min={0} max={500} {...register("minToOpen", { valueAsNumber: true })} />
            </FormField>
          </div>

          <ScheduleEditor control={control} register={register} errors={errors} />
          <FormError message={errors.root?.message} />
        </form>

        <DialogFooter>
          <Button type="submit" form="class-section-form" disabled={pending}>
            {pending ? "Đang lưu…" : isEdit ? "Lưu thay đổi" : "Mở lớp"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
