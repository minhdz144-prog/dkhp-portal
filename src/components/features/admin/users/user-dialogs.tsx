"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Copy, KeyRound, Pencil, UserPlus } from "lucide-react";
import { useState, useTransition } from "react";
import { Controller, useForm, type FieldValues, type Path, type Resolver } from "react-hook-form";
import { toast } from "sonner";
import { FormError, FormField, nativeInputClass } from "@/components/features/admin/form-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatDateVN } from "@/lib/datetime";
import { createUserAction, resetPasswordAction, updateUserAction } from "@/server/actions/user";
import type { AccountPolicy, LecturerRow, StudentRow } from "@/server/services/user-admin.service";
import {
  lecturerCreateSchema,
  lecturerUpdateSchema,
  STUDENT_STATUSES,
  studentCreateSchema,
  studentCreateWithBirthDateSchema,
  studentUpdateSchema,
  type LecturerCreateInput,
  type LecturerUpdateInput,
  type StudentCreateInput,
  type StudentUpdateInput,
} from "@/validations/user";

type Option = { id: string; label: string };
type Kind = "student" | "lecturer";

type Issued = { username: string; tempPassword: string; expiresAt?: string };

/** Hiển thị mật khẩu tạm MỘT LẦN — đóng hộp thoại là không xem lại được (chỉ đặt lại được). Bắt đổi ở lần đầu (T11.03). */
function TempPassword({ username, tempPassword: password, expiresAt }: Issued) {
  return (
    <div role="status" className="space-y-2 rounded-lg border border-success/30 bg-success-subtle p-4 text-sm">
      <p className="font-semibold">Thông tin đăng nhập (chỉ hiển thị một lần)</p>
      <p>
        Tên đăng nhập: <code className="font-mono font-semibold">{username}</code>
      </p>
      <p className="flex flex-wrap items-center gap-2">
        Mật khẩu tạm: <code className="rounded bg-surface px-2 py-1 font-mono font-semibold">{password}</code>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => navigator.clipboard.writeText(password).then(() => toast.success("Đã sao chép mật khẩu tạm"), () => toast.error("Không sao chép được"))}
        >
          <Copy className="size-3.5" aria-hidden="true" /> Sao chép
        </Button>
      </p>
      <p className="text-xs text-muted-foreground">
        Chỉ dùng để vào lần đầu: bắt buộc đổi ngay{expiresAt && `, hết hạn ${formatDateVN(new Date(expiresAt))}`}, nhập sai 10 lần thì phải đặt lại. Gửi
        cho người dùng qua kênh an toàn. Hệ thống không lưu mật khẩu ở dạng đọc được.
      </p>
    </div>
  );
}

function OptionSelect<T extends FieldValues>({ name, control, options, id }: { name: Path<T>; control: ReturnType<typeof useForm<T>>["control"]; options: Option[]; id: string }) {
  const items = options.map((o) => ({ value: o.id, label: o.label }));
  return (
    <Controller
      name={name}
      control={control}
      render={({ field }) => (
        <Select items={items} value={(field.value as string) || null} onValueChange={(v) => field.onChange(v ?? "")}>
          <SelectTrigger id={id} className="w-full">
            <SelectValue placeholder="— Chọn —" />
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
  );
}

export function CreateUserDialog({ kind, majors, faculties, policy }: { kind: Kind; majors: Option[]; faculties: Option[]; policy: AccountPolicy }) {
  const [open, setOpen] = useState(false);
  const [created, setCreated] = useState<Issued | null>(null);
  const [pending, startTransition] = useTransition();
  const isStudent = kind === "student";
  const year = new Date().getFullYear();
  const byBirthDate = isStudent && policy.initialPasswordByBirthDate;
  const studentSchema = byBirthDate ? studentCreateWithBirthDateSchema : studentCreateSchema;
  const form = useForm<StudentCreateInput | LecturerCreateInput>({
    resolver: zodResolver(isStudent ? studentSchema : lecturerCreateSchema) as Resolver<StudentCreateInput | LecturerCreateInput>,
    defaultValues: isStudent
      ? { studentCode: "", fullName: "", majorId: "", cohort: year, className: "", dateOfBirth: null, email: "" }
      : { lecturerCode: "", fullName: "", facultyId: "", academicTitle: "ThS." },
  });
  const { register, handleSubmit, formState, setError, reset, control } = form;
  const errors = formState.errors as Record<string, { message?: string } | undefined>;

  const onSubmit = handleSubmit((values) =>
    startTransition(async () => {
      const res = await createUserAction(kind, values);
      if (!res.ok) {
        if (res.code === "EMAIL_TAKEN" || res.code === "EMAIL_DOMAIN") setError("email" as Path<StudentCreateInput | LecturerCreateInput>, { message: res.error });
        else setError("root", { message: res.error });
        return;
      }
      setCreated(res.data);
      toast.success(`Đã tạo tài khoản ${res.data.username}`);
    }),
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          reset();
          setCreated(null);
        }
      }}
    >
      <DialogTrigger render={<Button />}>
        <UserPlus aria-hidden="true" /> {isStudent ? "Thêm sinh viên" : "Thêm giảng viên"}
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{isStudent ? "Thêm sinh viên" : "Thêm giảng viên"}</DialogTitle>
          <DialogDescription>
            {byBirthDate
              ? "Hệ thống tạo tài khoản với mật khẩu ban đầu theo ngày sinh — chỉ để vào lần đầu, bắt buộc đổi ngay."
              : "Hệ thống tạo tài khoản với mật khẩu tạm ngẫu nhiên — chỉ để vào lần đầu, bắt buộc đổi ngay."}
          </DialogDescription>
        </DialogHeader>
        {created ? (
          <TempPassword {...created} />
        ) : (
          <form id="create-user" method="post" onSubmit={onSubmit} className="grid gap-4" noValidate>
            {isStudent ? (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <FormField label="Mã sinh viên" htmlFor="studentCode" error={errors.studentCode?.message}>
                    <Input id="studentCode" inputMode="numeric" placeholder="2451010123" {...register("studentCode" as Path<StudentCreateInput>)} />
                  </FormField>
                  <FormField label="Khóa" htmlFor="cohort" error={errors.cohort?.message}>
                    <Input id="cohort" type="number" {...register("cohort" as Path<StudentCreateInput>, { valueAsNumber: true })} />
                  </FormField>
                </div>
                <FormField label="Họ và tên" htmlFor="fullName" error={errors.fullName?.message}>
                  <Input id="fullName" {...register("fullName")} />
                </FormField>
                <FormField label="Ngành" htmlFor="majorId" error={errors.majorId?.message}>
                  <OptionSelect name={"majorId" as Path<StudentCreateInput | LecturerCreateInput>} control={control} options={majors} id="majorId" />
                </FormField>
                <div className="grid gap-4 sm:grid-cols-2">
                  <FormField label="Lớp sinh hoạt" htmlFor="className" error={errors.className?.message}>
                    <Input id="className" placeholder="24DPM1" {...register("className" as Path<StudentCreateInput>)} />
                  </FormField>
                  <FormField label={byBirthDate ? "Ngày sinh" : "Ngày sinh (tùy chọn)"} htmlFor="dateOfBirth" error={errors.dateOfBirth?.message}>
                    <input
                      id="dateOfBirth"
                      type="date"
                      className={nativeInputClass}
                      aria-invalid={Boolean(errors.dateOfBirth)}
                      {...register("dateOfBirth" as Path<StudentCreateInput>, { setValueAs: (v: string | null) => v || null })}
                    />
                  </FormField>
                </div>
                {policy.emailDomains.length > 0 && (
                  <FormField label="Email trường cấp (tùy chọn)" htmlFor="email" error={errors.email?.message} hint={`Tên miền: ${policy.emailDomains.join(", ")}.`}>
                    <Input id="email" type="email" autoComplete="off" aria-invalid={Boolean(errors.email)} {...register("email" as Path<StudentCreateInput>)} />
                  </FormField>
                )}
              </>
            ) : (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <FormField label="Mã giảng viên" htmlFor="lecturerCode" error={errors.lecturerCode?.message}>
                    <Input id="lecturerCode" placeholder="gv021" {...register("lecturerCode" as Path<LecturerCreateInput>)} />
                  </FormField>
                  <FormField label="Học hàm / học vị" htmlFor="academicTitle" error={errors.academicTitle?.message}>
                    <Input id="academicTitle" placeholder="ThS." {...register("academicTitle" as Path<LecturerCreateInput>)} />
                  </FormField>
                </div>
                <FormField label="Họ và tên" htmlFor="fullName" error={errors.fullName?.message}>
                  <Input id="fullName" {...register("fullName")} />
                </FormField>
                <FormField label="Khoa" htmlFor="facultyId" error={errors.facultyId?.message}>
                  <OptionSelect name={"facultyId" as Path<StudentCreateInput | LecturerCreateInput>} control={control} options={faculties} id="facultyId" />
                </FormField>
              </>
            )}
            <FormError message={errors.root?.message} />
          </form>
        )}
        <DialogFooter>
          {created ? (
            <DialogClose render={<Button />}>Xong</DialogClose>
          ) : (
            <Button type="submit" form="create-user" disabled={pending}>
              {pending ? "Đang tạo…" : "Tạo tài khoản"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function EditStudentDialog({ student }: { student: StudentRow }) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const defaults: StudentUpdateInput = { fullName: student.fullName, className: student.className, status: student.status as StudentUpdateInput["status"] };
  const form = useForm<StudentUpdateInput>({ resolver: zodResolver(studentUpdateSchema), defaultValues: defaults });
  const statusItems = STUDENT_STATUSES.map((s) => ({ value: s.value, label: s.label }));
  const onSubmit = form.handleSubmit((values) =>
    startTransition(async () => {
      const res = await updateUserAction("student", student.id, values);
      if (!res.ok) return form.setError("root", { message: res.error });
      toast.success("Đã cập nhật sinh viên", { description: student.code });
      setOpen(false);
    }),
  );
  return (
    <Dialog open={open} onOpenChange={(n) => (setOpen(n), n && form.reset(defaults))}>
      <DialogTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`Sửa sinh viên ${student.code}`} />}>
        <Pencil aria-hidden="true" />
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Sửa sinh viên {student.code}</DialogTitle>
          <DialogDescription>Tình trạng khác “Đang học” → sinh viên không được đăng ký học phần (luật 1).</DialogDescription>
        </DialogHeader>
        <form id={`edit-sv-${student.id}`} onSubmit={onSubmit} className="grid gap-4" noValidate>
          <FormField label="Họ và tên" htmlFor="fullName" error={form.formState.errors.fullName?.message}>
            <Input id="fullName" {...form.register("fullName")} />
          </FormField>
          <FormField label="Lớp sinh hoạt" htmlFor="className" error={form.formState.errors.className?.message}>
            <Input id="className" {...form.register("className")} />
          </FormField>
          <FormField label="Tình trạng" htmlFor="status">
            <Controller
              name="status"
              control={form.control}
              render={({ field }) => (
                <Select items={statusItems} value={field.value} onValueChange={(v) => field.onChange(v ?? "dang-hoc")}>
                  <SelectTrigger id="status" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {statusItems.map((s) => (
                      <SelectItem key={s.value} value={s.value}>
                        {s.label}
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
          <Button type="submit" form={`edit-sv-${student.id}`} disabled={pending}>
            {pending ? "Đang lưu…" : "Lưu thay đổi"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function EditLecturerDialog({ lecturer, faculties }: { lecturer: LecturerRow; faculties: Option[] }) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const defaults: LecturerUpdateInput = { fullName: lecturer.fullName, facultyId: lecturer.facultyId, academicTitle: lecturer.academicTitle };
  const form = useForm<LecturerUpdateInput>({ resolver: zodResolver(lecturerUpdateSchema), defaultValues: defaults });
  const onSubmit = form.handleSubmit((values) =>
    startTransition(async () => {
      const res = await updateUserAction("lecturer", lecturer.id, values);
      if (!res.ok) return form.setError("root", { message: res.error });
      toast.success("Đã cập nhật giảng viên", { description: lecturer.code });
      setOpen(false);
    }),
  );
  return (
    <Dialog open={open} onOpenChange={(n) => (setOpen(n), n && form.reset(defaults))}>
      <DialogTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`Sửa giảng viên ${lecturer.code}`} />}>
        <Pencil aria-hidden="true" />
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Sửa giảng viên {lecturer.code}</DialogTitle>
        </DialogHeader>
        <form id={`edit-gv-${lecturer.id}`} onSubmit={onSubmit} className="grid gap-4" noValidate>
          <FormField label="Họ và tên" htmlFor="fullName" error={form.formState.errors.fullName?.message}>
            <Input id="fullName" {...form.register("fullName")} />
          </FormField>
          <FormField label="Học hàm / học vị" htmlFor="academicTitle">
            <Input id="academicTitle" {...form.register("academicTitle")} />
          </FormField>
          <FormField label="Khoa" htmlFor="facultyId" error={form.formState.errors.facultyId?.message}>
            <OptionSelect name="facultyId" control={form.control} options={faculties} id="facultyId" />
          </FormField>
          <FormError message={form.formState.errors.root?.message} />
        </form>
        <DialogFooter>
          <Button type="submit" form={`edit-gv-${lecturer.id}`} disabled={pending}>
            {pending ? "Đang lưu…" : "Lưu thay đổi"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ResetPasswordButton({ kind, id, username }: { kind: Kind; id: string; username: string }) {
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<Issued | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <Dialog open={open} onOpenChange={(n) => (setOpen(n), n && setResult(null))}>
      <DialogTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`Đặt lại mật khẩu ${username}`} />}>
        <KeyRound aria-hidden="true" />
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Đặt lại mật khẩu {username}?</DialogTitle>
          <DialogDescription>Mật khẩu cũ hết hiệu lực, mọi thiết bị đang đăng nhập bị đăng xuất, khóa tạm (nếu có) được gỡ.</DialogDescription>
        </DialogHeader>
        {result && <TempPassword {...result} />}
        <DialogFooter>
          {result ? (
            <DialogClose render={<Button />}>Xong</DialogClose>
          ) : (
            <>
              <DialogClose render={<Button variant="outline" />}>Hủy</DialogClose>
              <Button
                disabled={pending}
                onClick={() =>
                  startTransition(async () => {
                    const res = await resetPasswordAction(kind, id);
                    if (res.ok) setResult(res.data);
                    else toast.error("Chưa đặt lại được", { description: res.error });
                  })
                }
              >
                {pending ? "Đang đặt lại…" : "Đặt lại mật khẩu"}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
