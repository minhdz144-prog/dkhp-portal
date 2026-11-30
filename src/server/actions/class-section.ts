"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth-guard";
import type { CancelProgress } from "@/lib/class-cancel/cancel-loop";
import {
  cancelClassSection,
  continueCancel,
  deleteClassSection,
  reconcileSeatCounts,
  saveClassSection,
  type ReconcileResult,
} from "@/server/services/class-section.service";
import { fail, type ServiceResult } from "@/types/result";
import { classCancelInputSchema } from "@/validations/class-cancel";
import { classSectionInputSchema } from "@/validations/class-section";
import { objectIdSchema } from "@/validations/common";

/** Server Action lớp học phần — MỎNG theo mẫu actions/course.ts. */
const PATH = "/quan-tri/lop-hoc-phan";

export async function saveClassSectionAction(id: string | null, input: unknown): Promise<ServiceResult<{ id: string }>> {
  const guard = await requireRole("admin");
  if (!guard.ok) return guard;
  const parsed = classSectionInputSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ.", "VALIDATION");
  if (id !== null && !objectIdSchema.safeParse(id).success) return fail("Lớp học phần không tồn tại.", "NOT_FOUND");
  const result = await saveClassSection(id, parsed.data, guard.data);
  if (result.ok) revalidatePath(PATH);
  return result;
}

export async function deleteClassSectionAction(id: unknown): Promise<ServiceResult<{ id: string }>> {
  const guard = await requireRole("admin");
  if (!guard.ok) return guard;
  const parsed = objectIdSchema.safeParse(id);
  if (!parsed.success) return fail("Lớp học phần không tồn tại.", "NOT_FOUND");
  const result = await deleteClassSection(parsed.data, guard.data);
  if (result.ok) revalidatePath(PATH);
  return result;
}

/** "Đồng bộ sĩ số" (T3.07) — đưa sĩ số về đúng số đăng ký thật của từng lớp trong học kỳ. */
export async function reconcileSeatCountsAction(semesterId: unknown): Promise<ServiceResult<ReconcileResult>> {
  const guard = await requireRole("admin");
  if (!guard.ok) return guard;
  const parsed = objectIdSchema.safeParse(semesterId);
  if (!parsed.success) return fail("Học kỳ không tồn tại.", "NOT_FOUND");
  const result = await reconcileSeatCounts(parsed.data, guard.data);
  if (result.ok && result.data.fixed.length > 0) revalidatePath(PATH);
  return result;
}

/**
 * HỦY LỚP (Gđ 13) — lệnh 1: đổi trạng thái (không hoàn tác). KHÔNG `revalidatePath` (red team RT8): làm mới trang giữa vòng
 * lặp sẽ gỡ hộp thoại đang chạy (hàng loạt) → trình duyệt tự `router.refresh()` 1 lần khi người dùng đóng khung kết quả.
 */
export async function cancelClassSectionAction(id: unknown, input: unknown): Promise<ServiceResult<{ classCode: string; enrolledAt: number }>> {
  const guard = await requireRole("admin");
  if (!guard.ok) return guard;
  const sid = objectIdSchema.safeParse(id);
  if (!sid.success) return fail("Lớp học phần không tồn tại.", "NOT_FOUND");
  const parsed = classCancelInputSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ.", "VALIDATION");
  return cancelClassSection(sid.data, parsed.data);
}

/** Lệnh 2: dọn tiếp 1 lượt (≤ 10 s ở máy chủ) — KHÔNG nhận lý do (máy chủ dùng lý do đã lưu), KHÔNG revalidate. */
export async function continueCancelAction(id: unknown): Promise<ServiceResult<CancelProgress>> {
  const guard = await requireRole("admin");
  if (!guard.ok) return guard;
  const sid = objectIdSchema.safeParse(id);
  if (!sid.success) return fail("Lớp học phần không tồn tại.", "NOT_FOUND");
  return continueCancel(sid.data);
}
