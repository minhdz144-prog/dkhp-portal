"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth-guard";
import { deleteRegistrationPeriod, saveRegistrationPeriod } from "@/server/services/registration-period.service";
import { fail, type ServiceResult } from "@/types/result";
import { objectIdSchema } from "@/validations/common";
import { registrationPeriodInputSchema } from "@/validations/registration-period";

/** Server Action đợt đăng ký — MỎNG theo mẫu actions/course.ts. */
const PATH = "/quan-tri/dot-dang-ky";

export async function saveRegistrationPeriodAction(id: string | null, input: unknown): Promise<ServiceResult<{ id: string }>> {
  const guard = await requireRole("admin");
  if (!guard.ok) return guard;
  const parsed = registrationPeriodInputSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ.", "VALIDATION");
  if (id !== null && !objectIdSchema.safeParse(id).success) return fail("Đợt đăng ký không tồn tại.", "NOT_FOUND");
  const result = await saveRegistrationPeriod(id, parsed.data, guard.data);
  if (result.ok) {
    revalidatePath(PATH);
    revalidatePath("/sinh-vien/dang-ky-hoc-phan");
  }
  return result;
}

export async function deleteRegistrationPeriodAction(id: unknown): Promise<ServiceResult<{ id: string }>> {
  const guard = await requireRole("admin");
  if (!guard.ok) return guard;
  const parsed = objectIdSchema.safeParse(id);
  if (!parsed.success) return fail("Đợt đăng ký không tồn tại.", "NOT_FOUND");
  const result = await deleteRegistrationPeriod(parsed.data, guard.data);
  if (result.ok) revalidatePath(PATH);
  return result;
}
