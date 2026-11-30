import { ApiError, apiGet, apiGetOrNull, seg } from "@/lib/api/server";
import type { AssistantStatus, Conversation, ConversationSummary } from "@/lib/assistant/types";
import { fail, ok, type ServiceResult } from "@/types/result";

/**
 * FACADE ĐỌC của Trợ lý AI (Gđ 10) — gọi FastAPI `/me/assistant/*` bằng phiên của người đang đăng nhập.
 * Ghi (đồng ý, xóa, 👍/👎) ở `src/server/actions/assistant.ts`; luồng hỏi ở route handler `/api/tro-ly`.
 */

/** Trạng thái lỗi kết nối → `ServiceResult` (route GET + trang tự hiện thông báo, không vỡ trang). */
export async function getAssistantStatus(): Promise<ServiceResult<AssistantStatus>> {
  try {
    return ok(await apiGet<AssistantStatus>("/me/assistant/status"));
  } catch (error) {
    return fail(error instanceof ApiError ? error.message : "Không tải được trạng thái Trợ lý AI.", error instanceof ApiError ? error.code : undefined);
  }
}

export async function listConversations(): Promise<ConversationSummary[]> {
  return apiGet<ConversationSummary[]>("/me/assistant/conversations");
}

/** Cuộc trò chuyện của CHÍNH SV (backend lọc theo phiên); không có / của người khác → null. */
export async function getConversation(id: string): Promise<Conversation | null> {
  return apiGetOrNull<Conversation>(`/me/assistant/conversations/${seg(id)}`);
}
