import { z } from "zod";

/** Trợ lý AI (Gđ 10) — lớp kiểm tra 1 (route handler / Server Action); Pydantic ở backend là lớp 2. */

export const MAX_ASSISTANT_CHARS = 2000;
const objectId = z.string().regex(/^[0-9a-f]{24}$/, "Mã không hợp lệ.");

export const assistantAskSchema = z
  .object({
    text: z.string().trim().min(1, "Bạn chưa nhập câu hỏi.").max(MAX_ASSISTANT_CHARS, "Câu hỏi tối đa 2.000 ký tự."),
    clientId: z.uuid(),
    conversationId: objectId.optional(),
  })
  .strict();

export const assistantConsentSchema = z
  .object({
    version: z.string().min(1).max(40),
    ageConfirmed: z.literal(true, { error: "Bạn cần xác nhận từ 18 tuổi trở lên." }),
  })
  .strict();

export const assistantWithdrawSchema = z.object({ deleteHistory: z.boolean() }).strict();

export const assistantConversationIdSchema = objectId;

export const assistantRatingSchema = z
  .object({
    messageId: z.string().regex(/^m-[0-9a-f]{12}$/, "Mã tin không hợp lệ."),
    value: z.union([z.literal(1), z.literal(-1), z.literal(0)]),
    reason: z.enum(["wrong_data", "off_topic", "unclear"]).nullable().optional(),
  })
  .strict();
