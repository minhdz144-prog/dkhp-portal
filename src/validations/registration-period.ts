import { z } from "zod";
import { DATETIME_INPUT_RE } from "@/lib/datetime";
import { objectIdSchema } from "./common";

/**
 * Đợt đăng ký (T1.16). Thời điểm nhập từ `<input type="datetime-local">` dạng "2026-11-16T08:00",
 * LUÔN hiểu theo giờ Việt Nam (xem src/lib/datetime.ts). Chuỗi cùng định dạng so sánh được theo thứ tự chữ.
 */
export const registrationPeriodInputSchema = z
  .object({
    semesterId: objectIdSchema,
    name: z.string().trim().min(3, "Tên đợt quá ngắn.").max(120, "Tên đợt tối đa 120 ký tự."),
    openAt: z.string().regex(DATETIME_INPUT_RE, "Chọn thời điểm mở."),
    closeAt: z.string().regex(DATETIME_INPUT_RE, "Chọn thời điểm đóng."),
    /** "" = hạn hủy bằng thời điểm đóng */
    cancelDeadline: z.union([z.literal(""), z.string().regex(DATETIME_INPUT_RE, "Thời điểm không hợp lệ.")]),
    targetCohorts: z.array(z.number().int().min(2000).max(2100)).max(10),
    targetMajorIds: z.array(objectIdSchema).max(100),
  })
  .refine((v) => v.openAt < v.closeAt, { message: "Thời điểm đóng phải sau thời điểm mở.", path: ["closeAt"] })
  .refine((v) => v.cancelDeadline === "" || v.cancelDeadline >= v.openAt, { message: "Hạn hủy không được trước thời điểm mở.", path: ["cancelDeadline"] });

export type RegistrationPeriodInput = z.infer<typeof registrationPeriodInputSchema>;

export const registrationPeriodListQuerySchema = z.object({
  semesterId: objectIdSchema.optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
  pageSize: z.coerce.number().int().min(5).max(100).catch(20),
});

export type RegistrationPeriodListQuery = z.infer<typeof registrationPeriodListQuerySchema>;

export type PeriodStatus = "upcoming" | "open" | "closed";

/** Trạng thái đợt tại thời điểm `now` — nửa mở [openAt, closeAt), khớp luật 1. */
export function periodStatus(openAt: Date, closeAt: Date, now: Date): PeriodStatus {
  if (now < openAt) return "upcoming";
  if (now < closeAt) return "open";
  return "closed";
}
