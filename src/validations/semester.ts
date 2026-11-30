import { z } from "zod";
import { DATE_INPUT_RE, isRealDateInput } from "@/lib/datetime";
import { formatVndPlain, MAX_TUITION_PER_CREDIT, parseVndInput, VND_INPUT_ERROR } from "@/lib/tuition";

/**
 * Học kỳ (T1.14). Mã học kỳ KHÔNG nhập tay — suy ra từ năm học + kỳ ("2026-2027-HK2")
 * để không thể lệch giữa mã và năm học.
 *
 * Gđ 14 (T14.01): 2 ô học phí TÙY CHỌN — `tuitionPerCredit` (số nguyên VNĐ hoặc `null` = chưa công bố) + `tuitionDueDate`
 * ("" hoặc ngày có thật). 2 lược đồ:
 * - `semesterInputSchema` — Server Action + bộ ca dùng chung với Pydantic (`semester-tuition-vectors.json`): CHẶT, không
 *   nhận chuỗi "1000"/true/1.5; khóa vắng hợp lệ (backend GIỮ NGUYÊN giá cũ).
 * - `semesterFormSchema` — form: ô đơn giá là Ô CHỮ ("1.250.000") → số; luôn gửi ĐỦ 2 khóa (bỏ trống = `null` = xóa).
 */
const tuitionPriceSchema = z
  .number({ error: VND_INPUT_ERROR })
  .int("Đơn giá là số nguyên (đồng).")
  .min(0, "Không âm.")
  .max(MAX_TUITION_PER_CREDIT, `Tối đa ${formatVndPlain(MAX_TUITION_PER_CREDIT)} đ/tín chỉ.`);

const tuitionDueDateSchema = z.union([
  z.literal(""),
  z.string().regex(DATE_INPUT_RE, "Chọn ngày hạn nộp.").refine(isRealDateInput, "Ngày không có thật."),
]);

const baseFields = {
  academicYear: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{4}$/, "Năm học dạng 2026-2027.")
    .refine((v) => Number(v.slice(5)) === Number(v.slice(0, 4)) + 1, "Năm sau phải lớn hơn năm trước đúng 1 (ví dụ 2026-2027)."),
  term: z.union([z.literal(1), z.literal(2), z.literal(3)], { error: "Chọn học kỳ 1, 2 hoặc 3 (hè)." }),
  name: z.string().trim().max(100, "Tên tối đa 100 ký tự."),
  startDate: z.string().regex(DATE_INPUT_RE, "Chọn ngày bắt đầu."),
  endDate: z.string().regex(DATE_INPUT_RE, "Chọn ngày kết thúc."),
  minCredits: z.number({ error: "Nhập số tín chỉ tối thiểu." }).int().min(0, "Không âm.").max(60),
  maxCredits: z.number({ error: "Nhập số tín chỉ tối đa." }).int().min(1, "Tối thiểu 1.").max(60, "Tối đa 60."),
  isCurrent: z.boolean(),
};

type RuleFields = {
  minCredits: number;
  maxCredits: number;
  startDate: string;
  endDate: string;
  tuitionPerCredit?: number | null;
  tuitionDueDate?: string;
};

function withRules<T extends z.ZodType<RuleFields>>(schema: T): T {
  return schema
    .refine((v) => v.minCredits <= v.maxCredits, { message: "Tín chỉ tối thiểu phải ≤ tín chỉ tối đa.", path: ["minCredits"] })
    .refine((v) => v.startDate < v.endDate, { message: "Ngày kết thúc phải sau ngày bắt đầu.", path: ["endDate"] })
    .refine((v) => !v.tuitionDueDate || v.tuitionPerCredit != null, {
      message: "Nhập đơn giá trước khi đặt hạn nộp học phí.",
      path: ["tuitionDueDate"],
    });
}

export const semesterInputSchema = withRules(
  z.object({ ...baseFields, tuitionPerCredit: tuitionPriceSchema.nullable().optional(), tuitionDueDate: tuitionDueDateSchema.optional() }),
);

export const semesterFormSchema = withRules(
  z.object({
    ...baseFields,
    tuitionPerCredit: z
      .string()
      .transform((raw, ctx) => {
        const parsed = parseVndInput(raw);
        if (!parsed.ok) {
          ctx.addIssue({ code: "custom", message: parsed.error });
          return z.NEVER;
        }
        return parsed.value;
      })
      .pipe(tuitionPriceSchema.nullable()),
    tuitionDueDate: tuitionDueDateSchema,
  }),
);

export type SemesterInput = z.infer<typeof semesterInputSchema>;
export type SemesterFormValues = z.input<typeof semesterFormSchema>;

export const semesterCode = (academicYear: string, term: number) => `${academicYear}-HK${term}`;
export const defaultSemesterName = (academicYear: string, term: number) =>
  term === 3 ? `Học kỳ hè năm học ${academicYear.replace("-", "–")}` : `Học kỳ ${term} năm học ${academicYear.replace("-", "–")}`;

export const semesterListQuerySchema = z.object({
  q: z.string().trim().max(100).catch(""),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
  pageSize: z.coerce.number().int().min(5).max(100).catch(20),
});

export type SemesterListQuery = z.infer<typeof semesterListQuerySchema>;
