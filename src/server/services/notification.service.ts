import { apiGet, apiSend } from "@/lib/api/server";
import type { CurrentUser } from "@/lib/auth-guard";
import type { NotificationType } from "@/types/enums";
import type { ServiceResult } from "@/types/result";

/**
 * THÔNG BÁO CÁ NHÂN (T4.07). Từ T6.04 đọc + đánh dấu đã đọc, từ T6.05 cả việc GỬI (`notify`) đều ở backend FastAPI
 * (`notification_service.py` — "cố gắng hết sức", gọi SAU khi thao tác chính thành công, không làm hỏng thao tác chính).
 * - Đọc / đánh dấu đã đọc LUÔN lọc theo `userId` của phiên → không đọc/sửa được thông báo của người khác (chống IDOR),
 *   kể cả khi client gửi id thông báo của người khác.
 */

export type NotificationItem = {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  href: string | null;
  read: boolean;
  createdAt: string;
};

/** Thông báo của CHÍNH người gọi — từ T6.04: backend FastAPI `GET /me/notifications` (lọc theo phiên, chống IDOR). */
export async function listMyNotifications(_actor: CurrentUser, limit = 20): Promise<{ items: NotificationItem[]; unread: number }> {
  return apiGet<{ items: NotificationItem[]; unread: number }>("/me/notifications", { query: { limit } });
}

/** Đánh dấu đã đọc: `ids` cụ thể, hoặc tất cả khi rỗng. Chỉ tác động thông báo CỦA CHÍNH người gọi (backend lọc theo phiên). */
export async function markNotificationsRead(_actor: CurrentUser, ids?: string[]): Promise<ServiceResult<{ updated: number }>> {
  return apiSend<{ updated: number }>("POST", "/me/notifications/read", { ids: ids && ids.length > 0 ? ids : null });
}
