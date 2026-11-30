"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth-guard";
import { apiSend, seg } from "@/lib/api/server";
import type { AssistantRating } from "@/lib/assistant/types";
import { fail, type ServiceResult } from "@/types/result";
import {
  assistantConsentSchema,
  assistantConversationIdSchema,
  assistantRatingSchema,
  assistantWithdrawSchema,
} from "@/validations/assistant";

/** Server Action của Trợ lý AI (Gđ 10): requireRole("student") → Zod → FastAPI. Chỉ tác động dữ liệu của chính SV. */

const PAGE = "/sinh-vien/tro-ly";
const INVALID = () => fail("Dữ liệu không hợp lệ.", "VALIDATION");

export async function grantAssistantConsentAction(input: unknown): Promise<ServiceResult<{ version: string }>> {
  const guard = await requireRole("student");
  if (!guard.ok) return guard;
  const parsed = assistantConsentSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ.", "VALIDATION");
  return apiSend<{ version: string }>("POST", "/me/assistant/consent", parsed.data);
}

export async function withdrawAssistantConsentAction(input: unknown): Promise<ServiceResult<unknown>> {
  const guard = await requireRole("student");
  if (!guard.ok) return guard;
  const parsed = assistantWithdrawSchema.safeParse(input);
  if (!parsed.success) return INVALID();
  const result = await apiSend("DELETE", "/me/assistant/consent", undefined, { query: { deleteHistory: parsed.data.deleteHistory } });
  if (result.ok) revalidatePath(PAGE);
  return result;
}

export async function deleteConversationAction(id: string): Promise<ServiceResult<unknown>> {
  const guard = await requireRole("student");
  if (!guard.ok) return guard;
  const parsed = assistantConversationIdSchema.safeParse(id);
  if (!parsed.success) return INVALID();
  const result = await apiSend("DELETE", `/me/assistant/conversations/${seg(parsed.data)}`);
  if (result.ok) revalidatePath(PAGE);
  return result;
}

export async function deleteAllConversationsAction(): Promise<ServiceResult<unknown>> {
  const guard = await requireRole("student");
  if (!guard.ok) return guard;
  const result = await apiSend("DELETE", "/me/assistant/conversations");
  if (result.ok) revalidatePath(PAGE);
  return result;
}

export async function rateAssistantMessageAction(input: unknown): Promise<ServiceResult<AssistantRating>> {
  const guard = await requireRole("student");
  if (!guard.ok) return guard;
  const parsed = assistantRatingSchema.safeParse(input);
  if (!parsed.success) return INVALID();
  const { messageId, value, reason } = parsed.data;
  return apiSend<AssistantRating>("PUT", `/me/assistant/messages/${seg(messageId)}/rating`, { value, ...(value === -1 && reason ? { reason } : {}) });
}
