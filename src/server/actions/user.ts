"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth-guard";
import {
  createLecturer,
  createStudent,
  getContact,
  resetPassword,
  updateContact,
  updateLecturer,
  updateStudent,
  type Contact,
} from "@/server/services/user-admin.service";
import { fail, type ServiceResult } from "@/types/result";
import { objectIdSchema } from "@/validations/common";
import { contactSchema, lecturerCreateSchema, lecturerUpdateSchema, studentCreateSchema, studentUpdateSchema } from "@/validations/user";

/** Server Action quản lý người dùng — MỎNG: RBAC admin → Zod → service. */
type Kind = "student" | "lecturer";
const PATH = "/quan-tri/nguoi-dung";
const kindOk = (k: unknown): k is Kind => k === "student" || k === "lecturer";
const firstIssue = (e: { issues: { message: string }[] }) => fail(e.issues[0]?.message ?? "Dữ liệu không hợp lệ.", "VALIDATION");

export async function createUserAction(kind: unknown, input: unknown): Promise<ServiceResult<{ id: string; username: string; tempPassword: string; expiresAt: string }>> {
  const guard = await requireRole("admin");
  if (!guard.ok) return guard;
  if (!kindOk(kind)) return fail("Loại người dùng không hợp lệ.", "VALIDATION");
  const result =
    kind === "student"
      ? await (async () => {
          const p = studentCreateSchema.safeParse(input);
          return p.success ? createStudent(p.data, guard.data) : firstIssue(p.error);
        })()
      : await (async () => {
          const p = lecturerCreateSchema.safeParse(input);
          return p.success ? createLecturer(p.data, guard.data) : firstIssue(p.error);
        })();
  if (result.ok) revalidatePath(PATH);
  return result;
}

export async function updateUserAction(kind: unknown, id: unknown, input: unknown): Promise<ServiceResult<{ id: string }>> {
  const guard = await requireRole("admin");
  if (!guard.ok) return guard;
  if (!kindOk(kind)) return fail("Loại người dùng không hợp lệ.", "VALIDATION");
  const pid = objectIdSchema.safeParse(id);
  if (!pid.success) return fail("Người dùng không tồn tại.", "NOT_FOUND");
  let result: ServiceResult<{ id: string }>;
  if (kind === "student") {
    const p = studentUpdateSchema.safeParse(input);
    result = p.success ? await updateStudent(pid.data, p.data, guard.data) : firstIssue(p.error);
  } else {
    const p = lecturerUpdateSchema.safeParse(input);
    result = p.success ? await updateLecturer(pid.data, p.data, guard.data) : firstIssue(p.error);
  }
  if (result.ok) revalidatePath(PATH);
  return result;
}

export async function resetPasswordAction(kind: unknown, id: unknown): Promise<ServiceResult<{ username: string; tempPassword: string; expiresAt: string }>> {
  const guard = await requireRole("admin");
  if (!guard.ok) return guard;
  if (!kindOk(kind)) return fail("Loại người dùng không hợp lệ.", "VALIDATION");
  const pid = objectIdSchema.safeParse(id);
  if (!pid.success) return fail("Người dùng không tồn tại.", "NOT_FOUND");
  return resetPassword(kind, pid.data, guard.data);
}

/** Đọc email + ngày sinh + trạng thái kích hoạt của 1 người (mở hộp thoại mới đọc — danh sách không mang dữ liệu này). */
export async function getContactAction(kind: unknown, id: unknown): Promise<ServiceResult<Contact>> {
  const guard = await requireRole("admin");
  if (!guard.ok) return guard;
  if (!kindOk(kind)) return fail("Loại người dùng không hợp lệ.", "VALIDATION");
  const pid = objectIdSchema.safeParse(id);
  if (!pid.success) return fail("Người dùng không tồn tại.", "NOT_FOUND");
  return getContact(kind, pid.data);
}

export async function updateContactAction(kind: unknown, id: unknown, input: unknown): Promise<ServiceResult<{ changed: boolean }>> {
  const guard = await requireRole("admin");
  if (!guard.ok) return guard;
  if (!kindOk(kind)) return fail("Loại người dùng không hợp lệ.", "VALIDATION");
  const pid = objectIdSchema.safeParse(id);
  if (!pid.success) return fail("Người dùng không tồn tại.", "NOT_FOUND");
  const p = contactSchema.safeParse(input);
  if (!p.success) return firstIssue(p.error);
  return updateContact(kind, pid.data, p.data);
}
