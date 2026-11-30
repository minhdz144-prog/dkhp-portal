import { z } from "zod";
import { MAX_PERIOD_PER_DAY } from "@/lib/constants";
import { slotsConflict } from "@/server/rules/schedule-conflict";
import { objectIdSchema } from "./common";

/**
 * Zod schema lớp học phần (T1.15) — dùng chung form (React Hook Form) và Server Action.
 * Viết sẵn bởi Claude vì lịch học là đầu vào của luật 3 (trùng lịch): sai ở đây = sai luật.
 */

export const DAY_OPTIONS = [
  { value: 2, label: "Thứ 2" },
  { value: 3, label: "Thứ 3" },
  { value: 4, label: "Thứ 4" },
  { value: 5, label: "Thứ 5" },
  { value: 6, label: "Thứ 6" },
  { value: 7, label: "Thứ 7" },
  { value: 8, label: "Chủ nhật" },
] as const;

/** Tuần học tối đa trong 1 học kỳ (khớp validate của model ClassSection). */
export const MAX_WEEK = 25;

/**
 * Chuỗi tuần người dùng nhập → mảng số đã sắp xếp, bỏ trùng.
 * Chấp nhận: "1-15", "1-8, 10-15", "1,3,5", khoảng trắng tùy ý, gạch ngang "–".
 * Trả về null nếu sai cú pháp hoặc vượt [1, MAX_WEEK].
 */
export function parseWeeks(input: string): number[] | null {
  const parts = input.split(",").map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) return null;
  const weeks = new Set<number>();
  for (const part of parts) {
    const m = /^(\d{1,2})(?:\s*[-–]\s*(\d{1,2}))?$/.exec(part);
    if (!m) return null;
    const from = Number(m[1]);
    const to = m[2] ? Number(m[2]) : from;
    if (from < 1 || to > MAX_WEEK || from > to) return null;
    for (let w = from; w <= to; w++) weeks.add(w);
  }
  return [...weeks].sort((a, b) => a - b);
}

export const scheduleSlotSchema = z
  .object({
    dayOfWeek: z.number({ error: "Chọn thứ." }).int().min(2).max(8),
    startPeriod: z.number({ error: "Nhập tiết bắt đầu." }).int().min(1, "Tiết từ 1.").max(MAX_PERIOD_PER_DAY, `Tiết tối đa ${MAX_PERIOD_PER_DAY}.`),
    endPeriod: z.number({ error: "Nhập tiết kết thúc." }).int().min(1, "Tiết từ 1.").max(MAX_PERIOD_PER_DAY, `Tiết tối đa ${MAX_PERIOD_PER_DAY}.`),
    /** form nhập dạng chuỗi "1-15" → chuyển thành mảng số */
    weeks: z
      .union([z.string(), z.array(z.number().int())])
      .transform((v, ctx) => {
        const list = typeof v === "string" ? parseWeeks(v) : [...new Set(v)].sort((a, b) => a - b);
        if (!list || list.length === 0 || list.some((w) => w < 1 || w > MAX_WEEK)) {
          ctx.addIssue({ code: "custom", message: `Tuần học dạng "1-15" hoặc "1-8, 10-15", trong khoảng 1–${MAX_WEEK}.` });
          return z.NEVER;
        }
        return list;
      }),
    room: z.string().trim().max(30, "Tên phòng tối đa 30 ký tự.").default(""),
  })
  .refine((s) => s.startPeriod <= s.endPeriod, { message: "Tiết bắt đầu phải ≤ tiết kết thúc.", path: ["endPeriod"] });

export const classSectionInputSchema = z
  .object({
    semesterId: objectIdSchema,
    courseId: objectIdSchema,
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{2,4}\d{3,5}-\d{2}$/, "Mã lớp dạng <mã học phần>-<số thứ tự 2 chữ số>, ví dụ IT2101-02."),
    lecturerId: objectIdSchema.nullable(),
    capacity: z.number({ error: "Nhập sĩ số tối đa." }).int().min(1, "Sĩ số tối thiểu 1.").max(500, "Sĩ số tối đa 500."),
    minToOpen: z.number().int().min(0).max(500).default(15),
    schedule: z.array(scheduleSlotSchema).min(1, "Lớp phải có ít nhất 1 buổi học.").max(7, "Tối đa 7 buổi/tuần."),
  })
  .superRefine((v, ctx) => {
    // Các buổi của CÙNG 1 lớp không được trùng nhau (dùng lại đúng hàm của luật 3)
    for (let i = 0; i < v.schedule.length; i++) {
      for (let j = i + 1; j < v.schedule.length; j++) {
        if (slotsConflict(v.schedule[i], v.schedule[j])) {
          ctx.addIssue({ code: "custom", path: ["schedule", j], message: `Buổi ${j + 1} trùng thời gian với buổi ${i + 1}.` });
        }
      }
    }
    if (v.minToOpen > v.capacity) {
      ctx.addIssue({ code: "custom", path: ["minToOpen"], message: "Sĩ số tối thiểu để mở lớp không được lớn hơn sĩ số tối đa." });
    }
    // Mã lớp phải bắt đầu bằng mã học phần — service kiểm tra thêm (cần tra mã học phần trong DB)
  });

export type ClassSectionInput = z.input<typeof classSectionInputSchema>;
export type ClassSectionData = z.output<typeof classSectionInputSchema>;

/** Tham số danh sách lớp (searchParams) — học kỳ trống = học kỳ hiện tại. */
export const classSectionListQuerySchema = z.object({
  semesterId: objectIdSchema.optional().catch(undefined),
  q: z.string().trim().max(100).catch(""),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
  pageSize: z.coerce.number().int().min(5).max(100).catch(20),
  /** Gđ 13 — lọc: lớp mở dưới "Tối thiểu mở lớp" (ứng viên hủy hàng loạt) · lớp đã hủy. Trống = tất cả. */
  loc: z.enum(["duoi-toi-thieu", "da-huy"]).optional().catch(undefined),
});

export type ClassSectionListQuery = z.infer<typeof classSectionListQuerySchema>;
