import { z } from "zod";
import { objectIdSchema } from "@/validations/common";

/**
 * Thanh toán học phí (Gđ 14, P3) — Zod của Server Action ≡ `backend/app/schemas/payment.py`. Số tiền gửi lên CHỈ để đối chiếu
 * (máy chủ tự tính số tiền của lệnh). KHÔNG có trường URL nào nhận từ trình duyệt.
 */

export const TXN_REF_RE = /^HP[0-9]{6}[A-Z2-7]{12}$/;
export const txnRefSchema = z.string().regex(TXN_REF_RE, "Mã giao dịch không hợp lệ.");

export const paymentCreateSchema = z.object({
  semesterId: objectIdSchema,
  expectedAmount: z.number().int().min(0).max(1_000_000_000),
});

export const paymentSyncSchema = z.object({
  txnRef: txnRefSchema,
  returnQuery: z.string().max(4096).nullable(),
});

export const FAKE_OUTCOMES = ["success", "success_no_ipn", "cancel", "insufficient"] as const;
export const fakeCompleteSchema = z.object({ txnRef: txnRefSchema, outcome: z.enum(FAKE_OUTCOMES) });
