import { z } from "zod";
import { objectIdSchema } from "./common";

/** Quản lý người dùng (Phòng Đào tạo): tạo/sửa hồ sơ sinh viên, giảng viên. */

export const STUDENT_STATUSES = [
  { value: "dang-hoc", label: "Đang học" },
  { value: "bao-luu", label: "Bảo lưu" },
  { value: "tot-nghiep", label: "Tốt nghiệp" },
  { value: "thoi-hoc", label: "Thôi học" },
] as const;

const fullName = z.string().trim().min(4, "Họ tên quá ngắn.").max(80, "Họ tên tối đa 80 ký tự.");

/** Ngày sinh "YYYY-MM-DD" có thật, không ở tương lai; null = chưa nhập (API cho phép — T11.03). */
const dateOfBirth = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Ngày sinh không hợp lệ.")
  .refine((v) => {
    const d = new Date(`${v}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v) && v >= "1900-01-01" && d.getTime() <= Date.now();
  }, "Ngày sinh không hợp lệ.")
  .nullable();

/** Email trường cấp: "" = chưa có. Tên miền được phép do backend kiểm (cấu hình). */
const eduEmail = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, "Email quá dài.")
  .refine((v) => v === "" || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v), "Email không đúng dạng.");

export const studentCreateSchema = z.object({
  studentCode: z.string().trim().regex(/^\d{10}$/, "Mã sinh viên gồm 10 chữ số, ví dụ 2451010123."),
  fullName,
  majorId: objectIdSchema,
  cohort: z.number({ error: "Nhập khóa." }).int().min(2000).max(2100),
  className: z.string().trim().max(20),
  dateOfBirth: dateOfBirth.default(null),
  email: eduEmail.default(""),
});

/** Form "Thêm sinh viên" khi có cấu hình mật khẩu ban đầu theo ngày sinh: bắt buộc ngày sinh (API vẫn tùy chọn — thứ tự deploy). */
export const studentCreateWithBirthDateSchema = studentCreateSchema.refine((v) => v.dateOfBirth !== null, {
  path: ["dateOfBirth"],
  message: "Nhập ngày sinh — dùng để tạo mật khẩu ban đầu.",
});

/** Hộp thoại "Email & ngày sinh" (T11.03). */
export const contactSchema = z.object({ email: eduEmail, dateOfBirth });
export type ContactInput = z.infer<typeof contactSchema>;

export const studentUpdateSchema = z.object({
  fullName,
  className: z.string().trim().max(20),
  status: z.enum(["dang-hoc", "bao-luu", "tot-nghiep", "thoi-hoc"]),
});

export const lecturerCreateSchema = z.object({
  lecturerCode: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z][a-z0-9]{2,19}$/, "Mã giảng viên 3–20 ký tự chữ/số, bắt đầu bằng chữ, ví dụ gv021."),
  fullName,
  facultyId: objectIdSchema,
  academicTitle: z.string().trim().max(20),
});

export const lecturerUpdateSchema = lecturerCreateSchema.omit({ lecturerCode: true });

export type StudentCreateInput = z.infer<typeof studentCreateSchema>;
export type StudentUpdateInput = z.infer<typeof studentUpdateSchema>;
export type LecturerCreateInput = z.infer<typeof lecturerCreateSchema>;
export type LecturerUpdateInput = z.infer<typeof lecturerUpdateSchema>;

export const userListQuerySchema = z.object({
  "vai-tro": z.enum(["sinh-vien", "giang-vien"]).catch("sinh-vien"),
  q: z.string().trim().max(100).catch(""),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
  pageSize: z.coerce.number().int().min(5).max(100).catch(20),
});

/** Sửa ngành (danh mục khoa – ngành). */
export const majorUpdateSchema = z.object({
  name: z.string().trim().min(3, "Tên ngành quá ngắn.").max(150),
  nameEn: z.string().trim().max(150),
  facultyId: objectIdSchema.nullable(),
});
export type MajorUpdateInput = z.infer<typeof majorUpdateSchema>;
