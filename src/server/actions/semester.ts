"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth-guard";
import { deleteSemester, saveSemester } from "@/server/services/semester.service";
import { fail, type ServiceResult } from "@/types/result";
import { objectIdSchema } from "@/validations/common";
import { semesterInputSchema } from "@/validations/semester";

/** Server Action học kỳ — MỎNG theo mẫu actions/course.ts. */
const PATH = "/quan-tri/hoc-ky";

export async function saveSemesterAction(id: string | null, input: unknown): Promise<ServiceResult<{ id: string }>> {
  const guard = await requireRole("admin");
  if (!guard.ok) return guard;
  const parsed = semesterInputSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ.", "VALIDATION");
  if (id !== null && !objectIdSchema.safeParse(id).success) return fail("Học kỳ không tồn tại.", "NOT_FOUND");
  const result = await saveSemester(id, parsed.data, guard.data);
  if (result.ok) revalidatePath(PATH);
  return result;
}

export async function deleteSemesterAction(id: unknown): Promise<ServiceResult<{ id: string }>> {
  const guard = await requireRole("admin");
  if (!guard.ok) return guard;
  const parsed = objectIdSchema.safeParse(id);
  if (!parsed.success) return fail("Học kỳ không tồn tại.", "NOT_FOUND");
  const result = await deleteSemester(parsed.data, guard.data);
  if (result.ok) revalidatePath(PATH);
  return result;
}
