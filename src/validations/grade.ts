import { z } from "zod";
import { objectIdSchema } from "./common";

/** Điểm thành phần thang 10, tối đa 1 chữ số thập phân; null = chưa nhập (cho phép lưu dở). */
const scoreSchema = z
  .number({ error: "Điểm phải là số." })
  .min(0, "Điểm từ 0 đến 10.")
  .max(10, "Điểm từ 0 đến 10.")
  .refine((v) => Math.abs(v * 10 - Math.round(v * 10)) < 1e-9, "Điểm làm tròn tối đa 1 chữ số thập phân.")
  .nullable();

export const gradeRowSchema = z.object({
  studentId: objectIdSchema,
  attendance: scoreSchema,
  midterm: scoreSchema,
  final: scoreSchema,
});

export const gradeSheetSchema = z.object({
  rows: z.array(gradeRowSchema).max(500),
});

export type GradeRowInput = z.infer<typeof gradeRowSchema>;
export type GradeSheetInput = z.infer<typeof gradeSheetSchema>;
