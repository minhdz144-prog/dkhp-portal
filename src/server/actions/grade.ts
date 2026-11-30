"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth-guard";
import { lockGrades, saveGrades } from "@/server/services/grade.service";
import { fail, type ServiceResult } from "@/types/result";
import { objectIdSchema } from "@/validations/common";
import { gradeSheetSchema } from "@/validations/grade";

/** Server Action nhập/khóa điểm — MỎNG: RBAC (lecturer) → Zod → service (kiểm tra quyền THEO LỚP). */

export async function saveGradesAction(sectionId: unknown, input: unknown): Promise<ServiceResult<{ saved: number }>> {
  const guard = await requireRole("lecturer");
  if (!guard.ok) return guard;
  const id = objectIdSchema.safeParse(sectionId);
  if (!id.success) return fail("Lớp học phần không tồn tại.", "NOT_FOUND");
  const parsed = gradeSheetSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Dữ liệu điểm không hợp lệ.", "VALIDATION");
  const result = await saveGrades(guard.data, id.data, parsed.data);
  if (result.ok) revalidatePath(`/giang-vien/lop-hoc-phan/${id.data}`);
  return result;
}

export async function lockGradesAction(sectionId: unknown): Promise<ServiceResult<{ locked: number }>> {
  const guard = await requireRole("lecturer");
  if (!guard.ok) return guard;
  const id = objectIdSchema.safeParse(sectionId);
  if (!id.success) return fail("Lớp học phần không tồn tại.", "NOT_FOUND");
  const result = await lockGrades(guard.data, id.data);
  if (result.ok) {
    revalidatePath(`/giang-vien/lop-hoc-phan/${id.data}`);
    revalidatePath("/giang-vien/lop-hoc-phan");
  }
  return result;
}
