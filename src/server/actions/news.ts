"use server";

import { revalidatePath, updateTag } from "next/cache";
import { requireRole } from "@/lib/auth-guard";
import { deleteNews, saveNews } from "@/server/services/news-admin.service";
import { fail, type ServiceResult } from "@/types/result";
import { objectIdSchema } from "@/validations/common";
import { newsInputSchema } from "@/validations/news";

/**
 * Server Action tin tức — MỎNG. `updateTag("news")` (Next 16): hết hạn cache tin NGAY và người vừa sửa
 * thấy bản mới ở lần tải kế tiếp (read-your-own-writes) — khác `revalidateTag` (phục vụ bản cũ trong lúc làm mới).
 */
const PATH = "/quan-tri/tin-tuc";

export async function saveNewsAction(id: string | null, input: unknown): Promise<ServiceResult<{ id: string; slug: string }>> {
  const guard = await requireRole("admin");
  if (!guard.ok) return guard;
  const parsed = newsInputSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ.", "VALIDATION");
  if (id !== null && !objectIdSchema.safeParse(id).success) return fail("Tin không tồn tại.", "NOT_FOUND");
  const result = await saveNews(id, parsed.data, guard.data);
  if (result.ok) {
    updateTag("news");
    revalidatePath(PATH);
  }
  return result;
}

export async function deleteNewsAction(id: unknown): Promise<ServiceResult<{ id: string }>> {
  const guard = await requireRole("admin");
  if (!guard.ok) return guard;
  const parsed = objectIdSchema.safeParse(id);
  if (!parsed.success) return fail("Tin không tồn tại.", "NOT_FOUND");
  const result = await deleteNews(parsed.data, guard.data);
  if (result.ok) {
    updateTag("news");
    revalidatePath(PATH);
  }
  return result;
}
