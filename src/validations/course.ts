import { z } from "zod";
import { objectIdSchema } from "./common";

export { objectIdSchema };

/** Dữ liệu tạo/sửa học phần — dùng chung client (React Hook Form) và server (Server Action). */
export const courseInputSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2,4}\d{3,5}$/, "Mã học phần gồm 2–4 chữ cái và 3–5 chữ số, ví dụ IT2101."),
  name: z.string().trim().min(3, "Tên học phần quá ngắn.").max(200, "Tên học phần quá dài."),
  credits: z
    .number({ error: "Vui lòng nhập số tín chỉ." })
    .int("Số tín chỉ phải là số nguyên.")
    .min(1, "Tối thiểu 1 tín chỉ.")
    .max(15, "Tối đa 15 tín chỉ."),
  facultyId: objectIdSchema.nullable(),
  description: z.string().trim().max(2000, "Mô tả tối đa 2000 ký tự."),
  prerequisites: z
    .array(
      z.object({
        courseId: objectIdSchema,
        minScore: z.number().min(0).max(10),
      }),
    )
    .max(10, "Tối đa 10 học phần tiên quyết.")
    .refine((list) => new Set(list.map((p) => p.courseId)).size === list.length, "Học phần tiên quyết bị trùng."),
});

export type CourseInput = z.infer<typeof courseInputSchema>;

/** Tham số danh sách (từ searchParams) — luôn validate vì người dùng sửa URL được. */
export const courseListQuerySchema = z.object({
  q: z.string().trim().max(100).catch(""),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
  pageSize: z.coerce.number().int().min(5).max(100).catch(20),
});

export type CourseListQuery = z.infer<typeof courseListQuerySchema>;
