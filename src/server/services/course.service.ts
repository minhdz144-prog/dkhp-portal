import { apiGet, apiSend, seg } from "@/lib/api/server";
import type { CurrentUser } from "@/lib/auth-guard";
import type { ServiceResult } from "@/types/result";
import type { CourseInput, CourseListQuery } from "@/validations/course";

/* T6.04 (đọc, đối chiếu golden master) + T6.05 (ghi): mọi hàm của tệp này gọi backend FastAPI. */

/**
 * NGHIỆP VỤ HỌC PHẦN — MẪU CRUD cho các màn quản trị khác (học kỳ, lớp học phần, đợt đăng ký).
 * Nguyên tắc: (1) trả ServiceResult, không ném lỗi ra UI; (2) dữ liệu trả về là object thuần
 * (id dạng chuỗi) để truyền được sang Client Component; (3) ghi AuditLog TRONG CÙNG transaction.
 */

export type CourseRow = {
  id: string;
  code: string;
  name: string;
  credits: number;
  facultyId: string | null;
  facultyName: string | null;
  description: string;
  prerequisites: { courseId: string; code: string; minScore: number }[];
};

export type CourseOption = { id: string; code: string; name: string };

export type Paginated<T> = { items: T[]; total: number; page: number; pageSize: number; pageCount: number };


export async function listCourses(query: CourseListQuery): Promise<Paginated<CourseRow>> {
  return apiGet<Paginated<CourseRow>>("/admin/courses", { query: { q: query.q, page: query.page, pageSize: query.pageSize } });
}

/** Danh sách rút gọn cho ô chọn (học phần tiên quyết, mở lớp…). */
export async function listCourseOptions(): Promise<CourseOption[]> {
  return apiGet<CourseOption[]>("/admin/course-options");
}

export async function listFacultyOptions(): Promise<{ id: string; name: string }[]> {
  return apiGet<{ id: string; name: string }[]>("/admin/faculty-options");
}

/** Kiểm tra các tiên quyết tồn tại và không tạo chu trình. */

/* T6.05: các hàm GHI cũng gọi backend FastAPI (transaction + AuditLog + chặn vòng tiên quyết ở `course_service.py`). Lỗi nghiệp vụ → { ok: false, error, code } như bản TS cũ;
 * `actor` giữ trong chữ ký cho Server Action, backend tự xác định người dùng từ cookie phiên. */

export async function createCourse(input: CourseInput, _actor: CurrentUser): Promise<ServiceResult<{ id: string }>> {
  return apiSend<{ id: string }>("POST", "/admin/courses", input);
}

export async function updateCourse(id: string, input: CourseInput, _actor: CurrentUser): Promise<ServiceResult<{ id: string }>> {
  return apiSend<{ id: string }>("PUT", `/admin/courses/${seg(id)}`, input);
}

export async function deleteCourse(id: string, _actor: CurrentUser): Promise<ServiceResult<{ id: string }>> {
  return apiSend<{ id: string }>("DELETE", `/admin/courses/${seg(id)}`);
}
