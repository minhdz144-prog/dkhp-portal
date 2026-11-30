"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth-guard";
import type { VerificationData } from "@/lib/preference/verify";
import { getLotteryVerification, savePreference, withdrawPreference, type SaveResult } from "@/server/services/preference.service";
import { fail, type ServiceResult } from "@/types/result";
import { objectIdSchema } from "@/validations/common";
import { preferenceInputSchema } from "@/validations/preference";

/**
 * Server Action nguyện vọng (Gđ 12) — MỎNG: RBAC → Zod → facade → revalidate. Mọi luật (đợt mở, đối tượng, tiên quyết,
 * lớp hợp lệ, 30 lần lưu/giờ) kiểm lại ở backend; Zod ở đây chỉ chặn dữ liệu sai dạng sớm (cùng giới hạn với Pydantic).
 */

function revalidatePreferencePages() {
  revalidatePath("/sinh-vien/nguyen-vong");
  revalidatePath("/sinh-vien");
}

export async function savePreferenceAction(periodId: unknown, input: unknown): Promise<ServiceResult<SaveResult>> {
  const guard = await requireRole("student");
  if (!guard.ok) return guard;

  const pid = objectIdSchema.safeParse(periodId);
  if (!pid.success) return fail("Đợt nguyện vọng không tồn tại.", "NOT_FOUND");
  const parsed = preferenceInputSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Nguyện vọng không hợp lệ.", "VALIDATION_ERROR");

  const result = await savePreference(pid.data, parsed.data);
  if (result.ok) revalidatePreferencePages();
  return result;
}

export async function withdrawPreferenceAction(periodId: unknown): Promise<ServiceResult<{ withdrawn: boolean }>> {
  const guard = await requireRole("student");
  if (!guard.ok) return guard;

  const pid = objectIdSchema.safeParse(periodId);
  if (!pid.success) return fail("Đợt nguyện vọng không tồn tại.", "NOT_FOUND");

  const result = await withdrawPreference(pid.data);
  if (result.ok || result.code === "NOT_FOUND") revalidatePreferencePages();
  return result;
}

/**
 * Dữ liệu tự kiểm bốc thăm — CHỈ tải khi SV bấm "Kiểm tra bốc thăm" (không nhúng sẵn vào trang). Backend chỉ trả khi lần chạy
 * đã ghi xong và SV có tham gia; việc kiểm (băm, so) chạy hoàn toàn ở trình duyệt.
 */
export async function loadVerificationAction(periodId: unknown): Promise<ServiceResult<VerificationData>> {
  const guard = await requireRole("student");
  if (!guard.ok) return guard;

  const pid = objectIdSchema.safeParse(periodId);
  if (!pid.success) return fail("Đợt nguyện vọng không tồn tại.", "NOT_FOUND");

  const data = await getLotteryVerification(pid.data);
  return data ? { ok: true, data } : fail("Chưa có dữ liệu kiểm chứng — kết quả chỉ công bố khi Phòng Đào tạo ghi xong.", "NOT_READY");
}
