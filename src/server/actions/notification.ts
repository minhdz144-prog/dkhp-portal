"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth-guard";
import { ROLE_HOME } from "@/lib/roles";
import { markNotificationsRead } from "@/server/services/notification.service";
import { fail, type ServiceResult } from "@/types/result";
import { markNotificationsReadSchema } from "@/validations/notification";

/** Đánh dấu thông báo đã đọc (T4.07) — mọi vai trò; service chỉ tác động thông báo của chính người gọi. */
export async function markNotificationsReadAction(input: unknown): Promise<ServiceResult<{ updated: number }>> {
  const guard = await requireRole("student", "lecturer", "admin");
  if (!guard.ok) return guard;
  const parsed = markNotificationsReadSchema.safeParse(input ?? {});
  if (!parsed.success) return fail("Dữ liệu không hợp lệ.", "VALIDATION");
  const result = await markNotificationsRead(guard.data, parsed.data.ids);
  // Chỉ làm mới layout khu vực CỦA vai trò này (chuông nằm ở đó). KHÔNG dùng revalidatePath("/", "layout"):
  // nó xóa cache MỌI trang kể cả cổng công khai → ai cũng bấm liên tục được để ép render lại cả hệ thống (T4.08).
  if (result.ok && result.data.updated > 0) revalidatePath(ROLE_HOME[guard.data.role], "layout");
  return result;
}
