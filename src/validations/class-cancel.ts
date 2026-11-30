import { z } from "zod";

import { CANCEL_REASON_VALUES, NOTE_MAX, OTHER_NOTE_MIN } from "@/lib/class-cancel/reasons";

/**
 * HỦY LỚP (Gđ 13) — ≡ `ClassCancelInput` (Pydantic). Bộ ca DÙNG CHUNG: `backend/tests/fixtures/class-cancel-note-vectors.json`
 * (`tests/unit/class-cancel.test.ts` chạy cùng bộ với pytest).
 *
 * Ghi chú của PĐT đi THẲNG vào thông báo của SV/GV → NFC → cắt 2 đầu → chặn ký tự ẩn / điều khiển (xuống dòng, đảo chiều
 * văn bản U+202E, nối không độ rộng U+200D, ngăn dòng U+2028…) → ≤ 200 ký tự (đếm UTF-16 như backend).
 */
const HIDDEN = /[\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Cs}\p{Zl}\p{Zp}]/u;

export const cancelNoteSchema = z
  .string()
  .transform((s) => s.normalize("NFC").trim())
  .refine((s) => !HIDDEN.test(s), "Ghi chú có ký tự không hợp lệ (xuống dòng, ký tự ẩn…).")
  .refine((s) => s.length <= NOTE_MAX, `Ghi chú tối đa ${NOTE_MAX} ký tự.`);

export const classCancelInputSchema = z
  .object({
    reason: z.enum(CANCEL_REASON_VALUES, { error: "Chọn lý do hủy lớp." }),
    note: cancelNoteSchema.default(""),
    confirmCode: z.string().trim().toUpperCase().max(20).default(""),
    expectedEnrolled: z.number().int().min(0).max(500),
  })
  .superRefine((v, ctx) => {
    if (v.reason === "other" && v.note.length < OTHER_NOTE_MIN) {
      ctx.addIssue({ code: "custom", path: ["note"], message: `"Lý do khác" cần ghi chú ít nhất ${OTHER_NOTE_MIN} ký tự.` });
    }
  });

export type ClassCancelInput = z.input<typeof classCancelInputSchema>;
export type ClassCancelData = z.output<typeof classCancelInputSchema>;
