"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth-guard";
import { markTuitionRefund } from "@/server/services/payment.service";
import { fail, type ServiceResult } from "@/types/result";
import { tuitionRefundSchema } from "@/validations/tuition";

/** PĐT đánh dấu đã hoàn tay phần thừa (Gđ 14, P3) — `requireRole("admin")` dòng đầu + Zod; 1 lệnh → revalidate 1 lần. */
export async function markTuitionRefundAction(input: unknown): Promise<ServiceResult<{ id: string; amount: number }>> {
  const guard = await requireRole("admin");
  if (!guard.ok) return guard;
  const parsed = tuitionRefundSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ.", "VALIDATION");
  const result = await markTuitionRefund(parsed.data);
  if (result.ok) revalidatePath("/quan-tri/hoc-phi");
  return result;
}
