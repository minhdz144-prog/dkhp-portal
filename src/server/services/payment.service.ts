import { apiGetOrNull, apiSend, seg } from "@/lib/api/server";
import type { ServiceResult } from "@/types/result";

/**
 * THANH TOÁN HỌC PHÍ (Gđ 14, P3) — facade gọi backend FastAPI (`payment_service.py`). Số tiền của lệnh do MÁY CHỦ tính;
 * `expectedAmount` chỉ để đối chiếu (đổi → PREVIEW_STALE). Bí mật VNPay KHÔNG có ở Next.
 */

export type PaymentOrder = { txnRef: string; payUrl: string; amount: number; expiresAt: string };

export type PaymentStatus = "pending" | "paid" | "failed" | "expired" | "review";

export type PaymentSync = {
  txnRef: string;
  status: PaymentStatus;
  amount: number;
  expiresAt: string;
  paidAt: string | null;
  /** câu giải thích theo mã kết quả của VNPay (vd. "Bạn đã hủy giao dịch.") */
  message: string;
  /** null = không mang chuỗi trả về; false = chuỗi trả về sai chữ ký / không khớp lệnh (đã hỏi lại VNPay) */
  returnVerified: boolean | null;
};

export type FakeOrder = { txnRef: string; amount: number; orderInfo: string; status: PaymentStatus; expiresAt: string };

export async function createPayment(semesterId: string, expectedAmount: number): Promise<ServiceResult<PaymentOrder>> {
  return apiSend<PaymentOrder>("POST", "/me/payments", { semesterId, expectedAmount });
}

export async function syncPayment(txnRef: string, returnQuery: string | null): Promise<ServiceResult<PaymentSync>> {
  return apiSend<PaymentSync>("POST", `/me/payments/${seg(txnRef)}/sync`, { returnQuery });
}

/** Cổng giả lập (chỉ chế độ `fake`) — null khi tắt / lệnh không phải của SV đang đăng nhập. */
export async function getFakeOrder(txnRef: string): Promise<FakeOrder | null> {
  return apiGetOrNull<FakeOrder>(`/me/payments/fake/${seg(txnRef)}`);
}

export async function completeFakePayment(txnRef: string, outcome: string): Promise<ServiceResult<{ returnQuery: string }>> {
  return apiSend<{ returnQuery: string }>("POST", `/me/payments/fake/${seg(txnRef)}/complete`, { outcome });
}

export async function markTuitionRefund(input: {
  studentId: string;
  semesterId: string;
  expectedAmount: number;
  note: string;
}): Promise<ServiceResult<{ id: string; amount: number }>> {
  return apiSend<{ id: string; amount: number }>("POST", "/admin/tuition/refunds", input);
}
