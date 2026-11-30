import { ApiError, apiGet, apiSend, seg } from "@/lib/api/server";
import type { CurrentUser } from "@/lib/auth-guard";
import { fail, ok, type ServiceResult } from "@/types/result";
import type { ContactInput, LecturerCreateInput, LecturerUpdateInput, StudentCreateInput, StudentUpdateInput } from "@/validations/user";
import type { Paginated } from "./course.service";

/* T6.04 (đọc, đối chiếu golden master) + T6.05 (ghi): mọi hàm của tệp này gọi backend FastAPI. */

/**
 * QUẢN LÝ NGƯỜI DÙNG (Phòng Đào tạo).
 * - Tạo tài khoản SV: mật khẩu ban đầu theo ngày sinh nếu có cấu hình tiền tố, không thì ngẫu nhiên; GV + đặt lại luôn ngẫu nhiên.
 *   Hiện 1 lần, bắt đổi ở lần đăng nhập đầu, hạn 14 ngày, sai cộng dồn 10 lần là vô hiệu (T11.03).
 * - Tài khoản (`user` + `account`) và hồ sơ (Student/Lecturer) tạo trong CÙNG 1 transaction ở backend (T6.05; bản TS
 *   cũ phải xóa bù tài khoản khi tạo hồ sơ lỗi) + unique index tên đăng nhập/email ở DB.
 * - Không xóa người dùng (còn điểm, đăng ký, nhật ký) — đổi tình trạng "Thôi học" thay cho xóa.
 * - Tình trạng ≠ "Đang học" → luật 1 chặn đăng ký học phần.
 */

export type StudentRow = { id: string; userId: string; code: string; fullName: string; majorName: string; cohort: number; className: string; status: string };
export type LecturerRow = { id: string; userId: string; code: string; fullName: string; facultyId: string; facultyName: string; academicTitle: string };

export async function listStudents(q: string, page: number, pageSize: number): Promise<Paginated<StudentRow>> {
  return apiGet<Paginated<StudentRow>>("/admin/students", { query: { q, page, pageSize } });
}

export async function listLecturers(q: string, page: number, pageSize: number): Promise<Paginated<LecturerRow>> {
  return apiGet<Paginated<LecturerRow>>("/admin/lecturers", { query: { q, page, pageSize } });
}

export async function listMajorAndFacultyOptions(): Promise<{ majors: { id: string; label: string }[]; faculties: { id: string; label: string }[] }> {
  return apiGet("/admin/user-options");
}

type Created = { id: string; username: string; tempPassword: string; expiresAt: string };

/** Quy tắc tài khoản (T11.03) — backend không trả tiền tố mật khẩu. */
export type AccountPolicy = { initialPasswordByBirthDate: boolean; emailDomains: string[]; expiresInDays: number; maxFailures: number };

/** Email trường cấp + ngày sinh + trạng thái kích hoạt của 1 SV/GV (hộp thoại riêng, tách khỏi form sửa hồ sơ). */
export type Contact = {
  code: string;
  fullName: string;
  email: string | null;
  dateOfBirth: string | null;
  state: "active" | "pending" | "expired" | "voided";
  expiresAt: string | null;
  activatedAt: string | null;
};

/** Backend cũ (deploy frontend trước, backend sau) chưa có route → coi như chưa cấu hình gì, trang vẫn mở. */
export async function getAccountPolicy(): Promise<AccountPolicy> {
  try {
    return await apiGet<AccountPolicy>("/admin/account-policy");
  } catch (error) {
    if (error instanceof ApiError && error.code === "ROUTE_NOT_FOUND") {
      return { initialPasswordByBirthDate: false, emailDomains: [], expiresInDays: 14, maxFailures: 10 };
    }
    throw error;
  }
}

const baseOf = (kind: "student" | "lecturer") => (kind === "student" ? "/admin/students" : "/admin/lecturers");

/** Chỉ đọc; `NOT_FOUND` là envelope (không ném lỗi) → hộp thoại hiện câu lỗi. */
export async function getContact(kind: "student" | "lecturer", id: string): Promise<ServiceResult<Contact>> {
  try {
    return ok(await apiGet<Contact>(`${baseOf(kind)}/${seg(id)}/contact`));
  } catch (error) {
    if (error instanceof ApiError) return fail(error.message, error.code);
    throw error;
  }
}

export async function updateContact(kind: "student" | "lecturer", id: string, input: ContactInput): Promise<ServiceResult<{ changed: boolean }>> {
  return apiSend<{ changed: boolean }>("PUT", `${baseOf(kind)}/${seg(id)}/contact`, input);
}

/* T6.05 gói C: tạo/sửa/đặt lại mật khẩu gọi FastAPI (`user_admin_service.py`). Tài khoản + hồ sơ + nhật ký nằm trong
 * 1 transaction (bản TS cũ: xóa bù khi lỗi); mật khẩu tạm chỉ có trong phản hồi này — hiển thị 1 lần cho PĐT. */

export async function createStudent(input: StudentCreateInput, _actor: CurrentUser): Promise<ServiceResult<Created>> {
  return apiSend<Created>("POST", "/admin/students", input);
}

export async function createLecturer(input: LecturerCreateInput, _actor: CurrentUser): Promise<ServiceResult<Created>> {
  return apiSend<Created>("POST", "/admin/lecturers", input);
}

export async function updateStudent(id: string, input: StudentUpdateInput, _actor: CurrentUser): Promise<ServiceResult<{ id: string }>> {
  return apiSend<{ id: string }>("PUT", `/admin/students/${seg(id)}`, input);
}

export async function updateLecturer(id: string, input: LecturerUpdateInput, _actor: CurrentUser): Promise<ServiceResult<{ id: string }>> {
  return apiSend<{ id: string }>("PUT", `/admin/lecturers/${seg(id)}`, input);
}

/** Đặt lại mật khẩu (mật khẩu tạm mới) + thu hồi phiên + gỡ khóa tạm + thông báo cho chính người đó. */
export async function resetPassword(kind: "student" | "lecturer", id: string, _actor: CurrentUser): Promise<ServiceResult<{ username: string; tempPassword: string; expiresAt: string }>> {
  return apiSend("POST", `${baseOf(kind)}/${seg(id)}/reset-password`);
}
