import { apiGet, apiSend, seg } from "@/lib/api/server";
import type { CurrentUser } from "@/lib/auth-guard";
import type { ServiceResult } from "@/types/result";
import type { SemesterInput, SemesterListQuery } from "@/validations/semester";
import type { Paginated } from "./course.service";

/* T6.04 (đọc, đối chiếu golden master) + T6.05 (ghi): mọi hàm của tệp này gọi backend FastAPI. */

/** NGHIỆP VỤ HỌC KỲ (T1.14) — theo MẪU CRUD của course.service.ts. */

export type SemesterRow = {
  id: string;
  code: string;
  name: string;
  academicYear: string;
  term: 1 | 2 | 3;
  /** ISO — Client Component tự định dạng theo giờ VN */
  startDate: string;
  endDate: string;
  minCredits: number;
  maxCredits: number;
  isCurrent: boolean;
  classCount: number;
  periodCount: number;
  /** Gđ 14 — CHỈ có khi học kỳ đã công bố đơn giá (VNĐ/tín chỉ) */
  tuitionPerCredit?: number;
  /** ISO — hạn nộp học phí (cuối ngày giờ VN), chỉ khi có đơn giá */
  tuitionDueAt?: string;
};

export type SemesterOption = { id: string; code: string; name: string; isCurrent: boolean };

export async function listSemesters(query: SemesterListQuery): Promise<Paginated<SemesterRow>> {
  return apiGet<Paginated<SemesterRow>>("/admin/semesters", { query: { q: query.q, page: query.page, pageSize: query.pageSize } });
}

/** Danh sách rút gọn cho ô chọn (lớp học phần, đợt đăng ký) — học kỳ mới nhất trước. */
export async function listSemesterOptions(): Promise<SemesterOption[]> {
  return apiGet<SemesterOption[]>("/admin/semester-options");
}

/* T6.05: các hàm GHI cũng gọi backend FastAPI (`semester_service.py`: chỉ 1 học kỳ hiện tại trong cùng transaction). Lỗi nghiệp vụ → { ok: false, error, code } như bản TS cũ;
 * `actor` giữ trong chữ ký cho Server Action, backend tự xác định người dùng từ cookie phiên. */

export async function saveSemester(id: string | null, input: SemesterInput, _actor: CurrentUser): Promise<ServiceResult<{ id: string }>> {
  return id === null ? apiSend("POST", "/admin/semesters", input) : apiSend("PUT", `/admin/semesters/${seg(id)}`, input);
}

export async function deleteSemester(id: string, _actor: CurrentUser): Promise<ServiceResult<{ id: string }>> {
  return apiSend<{ id: string }>("DELETE", `/admin/semesters/${seg(id)}`);
}
