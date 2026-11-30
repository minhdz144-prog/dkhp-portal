"use server";

import { revalidatePath, updateTag } from "next/cache";
import { requireRole } from "@/lib/auth-guard";
import { updateMajor } from "@/server/services/catalog-admin.service";
import { fail, type ServiceResult } from "@/types/result";
import { objectIdSchema } from "@/validations/common";
import { majorUpdateSchema } from "@/validations/user";

/** Sửa ngành → updateTag("catalog"): trang Khoa/Viện, CTĐT công khai (dữ liệu 'use cache') cập nhật ngay. */
export async function updateMajorAction(id: unknown, input: unknown): Promise<ServiceResult<{ id: string }>> {
  const guard = await requireRole("admin");
  if (!guard.ok) return guard;
  const pid = objectIdSchema.safeParse(id);
  if (!pid.success) return fail("Ngành không tồn tại.", "NOT_FOUND");
  const parsed = majorUpdateSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ.", "VALIDATION");
  const result = await updateMajor(pid.data, parsed.data, guard.data);
  if (result.ok) {
    updateTag("catalog");
    revalidatePath("/quan-tri/khoa-nganh");
  }
  return result;
}
