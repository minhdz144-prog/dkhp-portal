"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth-guard";
import { createCourse, deleteCourse, updateCourse } from "@/server/services/course.service";
import { fail, type ServiceResult } from "@/types/result";
import { courseInputSchema, objectIdSchema } from "@/validations/course";

/**
 * Server Action MỎNG — MẪU cho mọi CRUD: (1) kiểm tra phiên + vai trò → (2) validate Zod
 * (kể cả khi client đã validate) → (3) gọi service → (4) revalidatePath. Không chứa nghiệp vụ.
 */

const PATH = "/quan-tri/hoc-phan";

export async function saveCourseAction(id: string | null, input: unknown): Promise<ServiceResult<{ id: string }>> {
  const guard = await requireRole("admin");
  if (!guard.ok) return guard;

  const parsed = courseInputSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ.", "VALIDATION");
  if (id !== null && !objectIdSchema.safeParse(id).success) return fail("Học phần không tồn tại.", "NOT_FOUND");

  const result = id ? await updateCourse(id, parsed.data, guard.data) : await createCourse(parsed.data, guard.data);
  if (result.ok) revalidatePath(PATH);
  return result;
}

export async function deleteCourseAction(id: unknown): Promise<ServiceResult<{ id: string }>> {
  const guard = await requireRole("admin");
  if (!guard.ok) return guard;

  const parsed = objectIdSchema.safeParse(id);
  if (!parsed.success) return fail("Học phần không tồn tại.", "NOT_FOUND");

  const result = await deleteCourse(parsed.data, guard.data);
  if (result.ok) revalidatePath(PATH);
  return result;
}
