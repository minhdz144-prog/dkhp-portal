import { z } from "zod";
import { DATETIME_INPUT_RE } from "@/lib/datetime";
import { objectIdSchema } from "./common";

/**
 * Đợt nguyện vọng (Gđ 12) — CÙNG ràng buộc với Pydantic `PreferencePeriodInput` (`backend/app/schemas/preference.py`):
 * giờ VN dạng "2026-11-16T08:00", mở < đóng, ≤ 10 khóa / 100 ngành, ưu tiên `none|cohort`, 1–10 học phần. Học kỳ hiện tại,
 * thế giới đóng (không trùng đợt trực tiếp cùng đối tượng), `LOTTERY_KEY` có cấu hình… do backend kiểm.
 */
export const preferencePeriodInputSchema = z
  .object({
    semesterId: objectIdSchema,
    name: z.string().trim().min(3, "Tên đợt quá ngắn.").max(120, "Tên đợt tối đa 120 ký tự."),
    openAt: z.string().regex(DATETIME_INPUT_RE, "Chọn thời điểm mở."),
    closeAt: z.string().regex(DATETIME_INPUT_RE, "Chọn thời điểm đóng."),
    targetCohorts: z.array(z.number().int().min(2000).max(2100)).max(10),
    targetMajorIds: z.array(objectIdSchema).max(100),
    priority: z.enum(["none", "cohort"]),
    maxCourses: z.number({ error: "Nhập số học phần tối đa." }).int().min(1, "Tối thiểu 1 học phần.").max(10, "Tối đa 10 học phần."),
  })
  .strict()
  .refine((v) => v.openAt < v.closeAt, { message: "Thời điểm đóng phải sau thời điểm mở.", path: ["closeAt"] });

export type PreferencePeriodInput = z.infer<typeof preferencePeriodInputSchema>;

export const dryRunInputSchema = z.object({ runs: z.number().int().min(1).max(20) }).strict();

/** Bảng kết quả từng SV (chỉ có khi đã ghi xong / đã dừng): trang, tìm theo mã SV (chỉ số), lọc "không ghi được" / "không nhận gì". */
export const allocationResultsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
  q: z.string().regex(/^\d{0,10}$/).catch(""),
  outcome: z.enum(["", "failed", "none"]).catch(""),
});

export type AllocationResultsQuery = z.infer<typeof allocationResultsQuerySchema>;
