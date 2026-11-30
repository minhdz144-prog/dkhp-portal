"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth-guard";
import type { ApplyProgress } from "@/lib/preference/apply-loop";
import {
  applyChunk,
  auditRun,
  computeRun,
  deletePreferencePeriod,
  dryRun,
  freezePeriod,
  savePreferencePeriod,
  stopRun,
  type AuditReport,
  type ComputeResult,
  type DryRunReport,
  type FreezeResult,
} from "@/server/services/allocation.service";
import { fail, type ServiceResult } from "@/types/result";
import { objectIdSchema } from "@/validations/common";
import { dryRunInputSchema, preferencePeriodInputSchema } from "@/validations/preference-period";

/**
 * Server Action đợt nguyện vọng + lần phân bổ (Gđ 12) — MỎNG: RBAC → Zod → facade → revalidate. Trạng thái (đã đóng chưa, đã chốt chưa,
 * 1 người ghi, CAS…) backend kiểm; bấm 2 lần / 2 tab không làm hỏng dữ liệu.
 */
const LIST = "/quan-tri/dot-nguyen-vong";

function revalidatePeriod(periodId?: string) {
  revalidatePath(LIST);
  if (periodId) revalidatePath(`${LIST}/${periodId}`);
  revalidatePath("/quan-tri");
  revalidatePath("/sinh-vien/nguyen-vong");
}

const badId = (what: string) => fail(`${what} không tồn tại.`, "NOT_FOUND");

export async function savePreferencePeriodAction(id: string | null, input: unknown): Promise<ServiceResult<{ id: string }>> {
  const guard = await requireRole("admin");
  if (!guard.ok) return guard;
  const parsed = preferencePeriodInputSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ.", "VALIDATION");
  if (id !== null && !objectIdSchema.safeParse(id).success) return badId("Đợt nguyện vọng");
  const result = await savePreferencePeriod(id, parsed.data);
  if (result.ok) {
    revalidatePeriod(result.data.id);
    revalidatePath("/sinh-vien/dang-ky-hoc-phan");
  }
  return result;
}

export async function deletePreferencePeriodAction(id: unknown): Promise<ServiceResult<{ id: string }>> {
  const guard = await requireRole("admin");
  if (!guard.ok) return guard;
  const parsed = objectIdSchema.safeParse(id);
  if (!parsed.success) return badId("Đợt nguyện vọng");
  const result = await deletePreferencePeriod(parsed.data);
  if (result.ok) revalidatePeriod();
  return result;
}

/** Chạy thử K lần với khóa ngẫu nhiên (không lưu): chỉ số tổng hợp theo học phần — không dữ liệu từng SV. */
export async function dryRunAction(periodId: unknown, input: unknown): Promise<ServiceResult<DryRunReport>> {
  const guard = await requireRole("admin");
  if (!guard.ok) return guard;
  const pid = objectIdSchema.safeParse(periodId);
  if (!pid.success) return badId("Đợt nguyện vọng");
  const parsed = dryRunInputSchema.safeParse(input);
  if (!parsed.success) return fail("Số lần chạy thử từ 1 đến 20.", "VALIDATION");
  return dryRun(pid.data, parsed.data.runs);
}

export async function freezeAction(periodId: unknown): Promise<ServiceResult<FreezeResult>> {
  const guard = await requireRole("admin");
  if (!guard.ok) return guard;
  const pid = objectIdSchema.safeParse(periodId);
  if (!pid.success) return badId("Đợt nguyện vọng");
  const result = await freezePeriod(pid.data);
  if (result.ok) revalidatePeriod(pid.data);
  return result;
}

export async function computeAction(periodId: unknown, runId: unknown): Promise<ServiceResult<ComputeResult>> {
  const guard = await requireRole("admin");
  if (!guard.ok) return guard;
  const pid = objectIdSchema.safeParse(periodId);
  const rid = objectIdSchema.safeParse(runId);
  if (!pid.success || !rid.success) return badId("Lần phân bổ");
  const result = await computeRun(rid.data);
  if (result.ok) revalidatePeriod(pid.data);
  return result;
}

/** 1 lô ghi (≤ 12 s ở máy chủ). Vòng lặp ở trình duyệt (`driveApply`) — KHÔNG revalidate từng lô (trang tự làm mới khi dừng). */
export async function applyChunkAction(runId: unknown): Promise<ServiceResult<ApplyProgress>> {
  const guard = await requireRole("admin");
  if (!guard.ok) return guard;
  const rid = objectIdSchema.safeParse(runId);
  if (!rid.success) return badId("Lần phân bổ");
  return applyChunk(rid.data);
}

export async function stopRunAction(periodId: unknown, runId: unknown): Promise<ServiceResult<{ released: number }>> {
  const guard = await requireRole("admin");
  if (!guard.ok) return guard;
  const pid = objectIdSchema.safeParse(periodId);
  const rid = objectIdSchema.safeParse(runId);
  if (!pid.success || !rid.success) return badId("Lần phân bổ");
  const result = await stopRun(rid.data);
  if (result.ok) revalidatePeriod(pid.data);
  return result;
}

/** Kiểm toán 6 bước — tính lại toàn bộ từ ảnh chụp (POST: có ngân sách thời gian ở máy chủ). */
export async function auditAction(runId: unknown): Promise<ServiceResult<AuditReport>> {
  const guard = await requireRole("admin");
  if (!guard.ok) return guard;
  const rid = objectIdSchema.safeParse(runId);
  if (!rid.success) return badId("Lần phân bổ");
  return auditRun(rid.data);
}
