import { apiGetOrNull } from "@/lib/api/server";
import type { TuitionAccountRow, TuitionStatus } from "@/lib/tuition";
import type { TuitionAccountsQuery } from "@/validations/tuition";
import type { Paginated } from "./course.service";

/**
 * HỌC PHÍ (Gđ 14) — facade gọi backend FastAPI (`tuition_service.py`). Sổ cái TÍNH ở máy chủ: phải thu = Σ tín chỉ đã đăng ký
 * × đơn giá học kỳ; P2 CHỈ ĐỌC (chưa có kênh thu → đã thu/đã hoàn = 0). Học kỳ không tồn tại → null.
 */

export type TuitionSemester = {
  id: string;
  code: string;
  name: string;
  isCurrent: boolean;
  /** chỉ khi học kỳ đã công bố đơn giá */
  tuitionPerCredit?: number;
  /** ISO — cuối ngày hạn nộp (giờ VN) */
  tuitionDueAt?: string;
};

export type TuitionLedger = { credits: number; due: number; paid: number; refunded: number; balance: number; status: TuitionStatus };

export type TuitionItem = { courseCode: string; courseName: string; sectionCode: string; credits: number; amount: number };

/** Gđ 14 (P3): chế độ thanh toán + lệnh chờ / đối soát của SV ở học kỳ đang xem. */
export type TuitionPaymentState = {
  mode: "off" | "fake" | "vnpay";
  pending: { txnRef: string; amount: number; expiresAt: string; resumable: boolean; payUrl: string } | null;
  review: boolean;
};

export type TuitionPaymentRow = {
  txnRef: string;
  amount: number;
  status: "pending" | "paid" | "failed" | "expired" | "review";
  createdAt: string;
  paidAt: string | null;
  late: boolean;
};

export type MyTuition = {
  /** false = học kỳ chưa công bố đơn giá (không phải lỗi) */
  published: boolean;
  semester: TuitionSemester | null;
  /** các học kỳ đã có đơn giá — mới nhất trước */
  semesters: TuitionSemester[];
  /** tín chỉ lấy từ lúc đăng ký (`Enrollment.credits`) — cùng nguồn với tổng */
  items: TuitionItem[];
  ledger: TuitionLedger;
  overdue: boolean;
  serverNow: string;
  /** P3 — lịch sử giao dịch (mới nhất trước, ≤ 20) */
  payments: TuitionPaymentRow[];
  refunds: { amount: number; at: string; note: string }[];
  payment: TuitionPaymentState;
};

export type TuitionSummary = {
  due: number;
  paid: number;
  refunded: number;
  owing: number;
  credit: number;
  students: { total: number; owing: number; settled: number; credit: number; review: number };
};

/** Hàng công nợ của PĐT — P3 thêm `studentId` (hộp hoàn tay) + `review` (số lệnh cần đối soát). */
export type TuitionAccountItem = TuitionAccountRow & {
  studentId: string;
  review: number;
  /** chỉ hàng "thừa": lệnh đã trả (mã lệnh + mã GD VNPay) để hoàn về đúng nguồn */
  paidRefs?: { txnRef: string; transactionNo: string }[];
};

export type TuitionAccounts = Paginated<TuitionAccountItem> & {
  published: boolean;
  semester: TuitionSemester | null;
  semesters: TuitionSemester[];
  /** tổng TOÀN học kỳ — không theo lọc/trang */
  summary: TuitionSummary;
};

export type TuitionExport = { published: boolean; semester: TuitionSemester | null; items: TuitionAccountRow[]; truncated: boolean };

export const TUITION_PAGE_SIZE = 20;

/** Phiếu báo của SV đang đăng nhập (theo phiên — không nhận mã SV). */
export async function getMyTuition(semesterId?: string): Promise<MyTuition | null> {
  return apiGetOrNull<MyTuition>("/me/tuition", semesterId ? { query: { semesterId } } : {});
}

export async function listTuitionAccounts(query: TuitionAccountsQuery): Promise<TuitionAccounts | null> {
  return apiGetOrNull<TuitionAccounts>("/admin/tuition", {
    query: { ...(query.hk ? { semesterId: query.hk } : {}), q: query.q, loc: query.loc, page: query.page, pageSize: TUITION_PAGE_SIZE },
  });
}

export async function exportTuitionAccounts(semesterId?: string): Promise<TuitionExport | null> {
  return apiGetOrNull<TuitionExport>("/admin/tuition/export", semesterId ? { query: { semesterId } } : {});
}
