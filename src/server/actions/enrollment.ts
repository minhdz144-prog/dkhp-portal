"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth-guard";
import {
  cancelEnrollment,
  joinWaitlist,
  leaveWaitlist,
  registerClass,
  type CancelResult,
  type RegisterResult,
  type WaitlistJoinResult,
} from "@/server/services/enrollment.service";
import { fail, type ServiceResult } from "@/types/result";
import { objectIdSchema } from "@/validations/common";

/**
 * Server Action đăng ký / hủy học phần — MỎNG: RBAC → Zod → service → revalidate.
 * Toàn bộ luật nằm ở `src/server/rules` + `enrollment.service`.
 */

function revalidateStudentPages() {
  revalidatePath("/sinh-vien/dang-ky-hoc-phan");
  revalidatePath("/sinh-vien/thoi-khoa-bieu");
}

export async function registerClassAction(classSectionId: unknown): Promise<ServiceResult<RegisterResult>> {
  const guard = await requireRole("student");
  if (!guard.ok) return guard;

  const parsed = objectIdSchema.safeParse(classSectionId);
  if (!parsed.success) return fail("Lớp học phần không tồn tại.", "NOT_FOUND");

  const result = await registerClass(guard.data, parsed.data);
  // Đã đăng ký từ trước (bấm 2 lần) cũng làm mới để giao diện khớp dữ liệu thật
  if (result.ok || result.code === "ALREADY_ENROLLED") revalidateStudentPages();
  return result;
}

export async function cancelEnrollmentAction(classSectionId: unknown): Promise<ServiceResult<CancelResult>> {
  const guard = await requireRole("student");
  if (!guard.ok) return guard;

  const parsed = objectIdSchema.safeParse(classSectionId);
  if (!parsed.success) return fail("Lớp học phần không tồn tại.", "NOT_FOUND");

  const result = await cancelEnrollment(guard.data, parsed.data);
  if (result.ok || result.code === "NOT_ENROLLED") revalidateStudentPages();
  return result;
}

/** Vào danh sách chờ khi lớp đầy (T5.05). */
export async function joinWaitlistAction(classSectionId: unknown): Promise<ServiceResult<WaitlistJoinResult>> {
  const guard = await requireRole("student");
  if (!guard.ok) return guard;

  const parsed = objectIdSchema.safeParse(classSectionId);
  if (!parsed.success) return fail("Lớp học phần không tồn tại.", "NOT_FOUND");

  const result = await joinWaitlist(guard.data, parsed.data);
  if (result.ok || result.code === "ALREADY_WAITING") revalidateStudentPages();
  return result;
}

/** Rời danh sách chờ (T5.05). */
export async function leaveWaitlistAction(classSectionId: unknown): Promise<ServiceResult<{ classCode: string }>> {
  const guard = await requireRole("student");
  if (!guard.ok) return guard;

  const parsed = objectIdSchema.safeParse(classSectionId);
  if (!parsed.success) return fail("Lớp học phần không tồn tại.", "NOT_FOUND");

  const result = await leaveWaitlist(guard.data, parsed.data);
  if (result.ok || result.code === "NOT_WAITING") revalidateStudentPages();
  return result;
}
