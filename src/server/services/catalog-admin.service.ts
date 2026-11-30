import { apiGet, apiSend, seg } from "@/lib/api/server";
import type { CurrentUser } from "@/lib/auth-guard";
import type { ServiceResult } from "@/types/result";

/* T6.04 (đọc) + T6.05 (ghi): mọi hàm của tệp này gọi backend FastAPI. */

/** DANH MỤC KHOA – NGÀNH + DANH SÁCH CTĐT cho Phòng Đào tạo. Sửa xong → action gọi updateTag("catalog"). */

export type FacultyAdminRow = { id: string; name: string; type: string; website: string | null; majorCount: number };
export type MajorAdminRow = { id: string; code: string; name: string; nameEn: string; facultyId: string | null; facultyName: string | null; studentCount: number; hasCurriculum: boolean };

export async function getCatalog(q: string): Promise<{ faculties: FacultyAdminRow[]; majors: MajorAdminRow[] }> {
  return apiGet("/admin/catalog", { query: { q } });
}

/** T6.05: sửa ngành gọi FastAPI (`catalog_admin_service.update_major` — transaction + AuditLog). */
export async function updateMajor(id: string, input: { name: string; nameEn: string; facultyId: string | null }, _actor: CurrentUser): Promise<ServiceResult<{ id: string }>> {
  return apiSend<{ id: string }>("PUT", `/admin/majors/${seg(id)}`, input);
}

export type CurriculumAdminRow = { id: string; majorCode: string; majorName: string; cohort: number; totalCredits: number; semesters: number; courses: number; source: string; officialUrl: string | null };

export async function listCurricula(): Promise<CurriculumAdminRow[]> {
  return apiGet<CurriculumAdminRow[]>("/admin/curricula");
}
