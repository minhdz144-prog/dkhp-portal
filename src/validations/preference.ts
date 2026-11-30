import { z } from "zod";
import { objectIdSchema } from "@/validations/common";

/**
 * Nguyện vọng (Gđ 12) — CÙNG giới hạn với Pydantic `backend/app/schemas/preference.py` (lớp kiểm tra thứ 2 ở API):
 * ≤ 10 học phần, ≤ 6 lớp chấp nhận / học phần, không trùng học phần, không trùng lớp, ngày muốn trống 2…8 (Chủ nhật = 8) hoặc null.
 * `.strict()` = trường lạ bị từ chối (như `extra="forbid"`).
 */
export const MAX_WISH_COURSES = 10;
export const MAX_ACCEPTED_SECTIONS = 6;

export const prefsSchema = z
  .object({
    avoidEarly: z.boolean(),
    avoidEvening: z.boolean(),
    compactDays: z.boolean(),
    freeDay: z.number().int().min(2).max(8).nullable(),
    minimizeGaps: z.boolean(),
  })
  .strict();

export const wishCourseSchema = z
  .object({
    courseId: objectIdSchema,
    sectionIds: z.array(objectIdSchema).max(MAX_ACCEPTED_SECTIONS, `Tối đa ${MAX_ACCEPTED_SECTIONS} lớp chấp nhận cho 1 học phần.`),
  })
  .strict()
  .refine((c) => new Set(c.sectionIds.map((s) => s.toLowerCase())).size === c.sectionIds.length, "Lớp chấp nhận bị trùng.");

export const preferenceInputSchema = z
  .object({
    courses: z
      .array(wishCourseSchema)
      .min(1, "Chọn ít nhất 1 học phần.")
      .max(MAX_WISH_COURSES, `Tối đa ${MAX_WISH_COURSES} học phần trong 1 nguyện vọng.`),
    prefs: prefsSchema,
  })
  .strict()
  .refine((d) => new Set(d.courses.map((c) => c.courseId.toLowerCase())).size === d.courses.length, "Một học phần chỉ có 1 dòng trong nguyện vọng.");

export type PreferenceInput = z.infer<typeof preferenceInputSchema>;
