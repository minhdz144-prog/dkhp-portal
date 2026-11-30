"use server";

import { requireRole } from "@/lib/auth-guard";
import { completeFakePayment, createPayment, syncPayment, type PaymentOrder, type PaymentSync } from "@/server/services/payment.service";
import { fail, type ServiceResult } from "@/types/result";
import { fakeCompleteSchema, paymentCreateSchema, paymentSyncSchema } from "@/validations/payment";

/**
 * Thanh toán học phí (Gđ 14, P3) — Server Action MỎNG: `requireRole("student")` dòng đầu + Zod → backend. KHÔNG
 * `revalidatePath` (trang tự `router.refresh()` 1 lần); KHÔNG nhận URL nào từ trình duyệt.
 */

export async function createPaymentAction(semesterId: unknown, expectedAmount: unknown): Promise<ServiceResult<PaymentOrder>> {
  const guard = await requireRole("student");
  if (!guard.ok) return guard;
  const parsed = paymentCreateSchema.safeParse({ semesterId, expectedAmount });
  if (!parsed.success) return fail("Dữ liệu không hợp lệ.", "VALIDATION");
  return createPayment(parsed.data.semesterId, parsed.data.expectedAmount);
}

export async function syncPaymentAction(txnRef: unknown, returnQuery: unknown): Promise<ServiceResult<PaymentSync>> {
  const guard = await requireRole("student");
  if (!guard.ok) return guard;
  const parsed = paymentSyncSchema.safeParse({ txnRef, returnQuery: returnQuery ?? null });
  if (!parsed.success) return fail("Không tìm thấy giao dịch.", "NOT_FOUND");
  return syncPayment(parsed.data.txnRef, parsed.data.returnQuery);
}

export async function completeFakePaymentAction(txnRef: unknown, outcome: unknown): Promise<ServiceResult<{ returnQuery: string }>> {
  const guard = await requireRole("student");
  if (!guard.ok) return guard;
  const parsed = fakeCompleteSchema.safeParse({ txnRef, outcome });
  if (!parsed.success) return fail("Không tìm thấy giao dịch.", "NOT_FOUND");
  return completeFakePayment(parsed.data.txnRef, parsed.data.outcome);
}
