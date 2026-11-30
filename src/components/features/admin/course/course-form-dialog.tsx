"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Pencil, Plus, X } from "lucide-react";
import { useMemo, useState, useTransition } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DEFAULT_PASS_SCORE } from "@/lib/constants";
import { saveCourseAction } from "@/server/actions/course";
import type { CourseOption, CourseRow } from "@/server/services/course.service";
import { courseInputSchema, type CourseInput } from "@/validations/course";

/**
 * Hộp thoại TẠO / SỬA học phần — MẪU form cho mọi CRUD:
 * React Hook Form + zodResolver (cùng schema với server) → useTransition gọi Server Action →
 * thành công: đóng + toast; thất bại: hiện lỗi tiếng Việt trong form (không đóng hộp thoại).
 */

const NO_FACULTY = "__none__";

export function CourseFormDialog({
  course,
  courseOptions,
  facultyOptions,
}: {
  /** có → chế độ sửa; không → tạo mới */
  course?: CourseRow;
  courseOptions: CourseOption[];
  facultyOptions: { id: string; name: string }[];
}) {
  const isEdit = Boolean(course);
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [prereqFilter, setPrereqFilter] = useState("");

  const defaultValues: CourseInput = {
    code: course?.code ?? "",
    name: course?.name ?? "",
    credits: course?.credits ?? 3,
    facultyId: course?.facultyId ?? null,
    description: course?.description ?? "",
    prerequisites: course?.prerequisites.map((p) => ({ courseId: p.courseId, minScore: p.minScore })) ?? [],
  };

  const form = useForm<CourseInput>({ resolver: zodResolver(courseInputSchema), defaultValues });
  const { register, control, handleSubmit, formState, setError, reset } = form;
  const errors = formState.errors;

  // Không cho chọn chính nó làm tiên quyết; lọc theo ô tìm nhanh
  const selectable = useMemo(() => {
    const q = prereqFilter.trim().toLowerCase();
    return courseOptions
      .filter((c) => c.id !== course?.id)
      .filter((c) => !q || c.code.toLowerCase().includes(q) || c.name.toLowerCase().includes(q));
  }, [courseOptions, course?.id, prereqFilter]);
  const codeById = useMemo(() => new Map(courseOptions.map((c) => [c.id, c.code])), [courseOptions]);
  const facultyItems = [{ value: NO_FACULTY, label: "— Không chọn —" }, ...facultyOptions.map((f) => ({ value: f.id, label: f.name }))];

  const onSubmit = handleSubmit((values) => {
    startTransition(async () => {
      const result = await saveCourseAction(course?.id ?? null, values);
      if (!result.ok) {
        setError("root", { message: result.error });
        return;
      }
      toast.success(isEdit ? "Đã cập nhật học phần" : "Đã thêm học phần", { description: `${values.code} — ${values.name}` });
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
      <DialogTrigger
        render={
          isEdit ? (
            <Button variant="ghost" size="icon-sm" aria-label={`Sửa học phần ${course?.code}`} />
          ) : (
            <Button />
          )
        }
      >
        {isEdit ? <Pencil aria-hidden="true" /> : (<><Plus aria-hidden="true" /> Thêm học phần</>)}
      </DialogTrigger>

      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{isEdit ? `Sửa học phần ${course?.code}` : "Thêm học phần"}</DialogTitle>
          <DialogDescription>Học phần tiên quyết phải đạt điểm tối thiểu {DEFAULT_PASS_SCORE} (thang 10).</DialogDescription>
        </DialogHeader>

        <form id="course-form" onSubmit={onSubmit} className="grid gap-4" noValidate>
          <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
            <Field label="Mã học phần" htmlFor="code" error={errors.code?.message}>
              <Input id="code" placeholder="IT2101" autoComplete="off" aria-invalid={Boolean(errors.code)} {...register("code")} />
            </Field>
            <Field label="Số tín chỉ" htmlFor="credits" error={errors.credits?.message}>
              <Input id="credits" type="number" min={1} max={15} inputMode="numeric" aria-invalid={Boolean(errors.credits)} {...register("credits", { valueAsNumber: true })} />
            </Field>
          </div>

          <Field label="Tên học phần" htmlFor="name" error={errors.name?.message}>
            <Input id="name" placeholder="Cấu trúc dữ liệu và giải thuật" aria-invalid={Boolean(errors.name)} {...register("name")} />
          </Field>

          <Field label="Khoa phụ trách" htmlFor="facultyId" error={errors.facultyId?.message}>
            <Controller
              name="facultyId"
              control={control}
              render={({ field }) => (
                <Select items={facultyItems} value={field.value ?? NO_FACULTY} onValueChange={(v) => field.onChange(v && v !== NO_FACULTY ? v : null)}>
                  <SelectTrigger id="facultyId" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {facultyItems.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </Field>

          <Controller
            name="prerequisites"
            control={control}
            render={({ field }) => {
              const selected = new Set(field.value.map((p) => p.courseId));
              const toggle = (id: string) =>
                field.onChange(
                  selected.has(id)
                    ? field.value.filter((p) => p.courseId !== id)
                    : [...field.value, { courseId: id, minScore: DEFAULT_PASS_SCORE }],
                );
              return (
                <fieldset className="grid gap-2">
                  <legend className="mb-1 text-sm font-medium">Học phần tiên quyết</legend>
                  {field.value.length > 0 && (
                    <div className="flex flex-wrap gap-1.5" aria-live="polite">
                      {field.value.map((p) => (
                        <span key={p.courseId} className="inline-flex items-center gap-1 rounded-sm bg-primary-subtle px-2 py-1 font-mono text-xs text-secondary-foreground">
                          {codeById.get(p.courseId) ?? "?"}
                          <button type="button" onClick={() => toggle(p.courseId)} aria-label={`Bỏ ${codeById.get(p.courseId)}`} className="rounded hover:text-destructive">
                            <X className="size-3" aria-hidden="true" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                  <Input placeholder="Lọc theo mã hoặc tên…" value={prereqFilter} onChange={(e) => setPrereqFilter(e.target.value)} aria-label="Lọc học phần tiên quyết" />
                  <div className="max-h-44 overflow-y-auto rounded-lg border bg-card p-1">
                    {selectable.length === 0 ? (
                      <p className="p-3 text-center text-sm text-muted-foreground">Không có học phần phù hợp.</p>
                    ) : (
                      selectable.map((c) => (
                        <label key={c.id} className="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-sm hover:bg-muted">
                          <input type="checkbox" className="size-4 accent-primary" checked={selected.has(c.id)} onChange={() => toggle(c.id)} />
                          <span className="font-mono text-xs text-muted-foreground">{c.code}</span>
                          <span className="truncate">{c.name}</span>
                        </label>
                      ))
                    )}
                  </div>
                  {errors.prerequisites?.message && <p className="text-sm text-destructive">{errors.prerequisites.message}</p>}
                </fieldset>
              );
            }}
          />

          <Field label="Mô tả" htmlFor="description" error={errors.description?.message}>
            <textarea
              id="description"
              rows={3}
              className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
              placeholder="Mục tiêu, nội dung chính của học phần (không bắt buộc)"
              {...register("description")}
            />
          </Field>

          {errors.root?.message && (
            <p role="alert" className="rounded-lg bg-danger-subtle px-3 py-2 text-sm text-destructive">
              {errors.root.message}
            </p>
          )}
        </form>

        <DialogFooter>
          <Button type="submit" form="course-form" disabled={pending}>
            {pending ? "Đang lưu…" : isEdit ? "Lưu thay đổi" : "Thêm học phần"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Field({ label, htmlFor, error, children }: { label: string; htmlFor: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
