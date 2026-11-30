import { apiGet, apiGetOrNull, apiSend, seg } from "@/lib/api/server";
import type { CurrentUser } from "@/lib/auth-guard";
import type { DEFAULT_WEIGHTS } from "@/lib/grading";
import type { ServiceResult } from "@/types/result";
import type { GradeSheetInput } from "@/validations/grade";

/* T6.04 (đọc, đối chiếu golden master) + T6.05 (ghi): mọi hàm của tệp này gọi backend FastAPI. */

/**
 * NHẬP ĐIỂM CỦA GIẢNG VIÊN (T3.01).
 *
 * ⚠ Phân quyền THEO ĐỐI TƯỢNG: vai trò "lecturer" là chưa đủ — mọi thao tác kiểm tra giảng viên
 * ĐƯỢC PHÂN CÔNG đúng lớp đó (`ClassSection.lecturerId`). Không có bước này, GV đổi id trên URL
 * là xem/sửa được điểm lớp của người khác (lỗ hổng IDOR).
 * Khóa điểm: sau khi khóa, mọi lần lưu đều bị từ chối (điểm chính thức — điều kiện tiên quyết luật 2).
 */

export type LecturerSectionRow = {
  id: string;
  code: string;
  courseCode: string;
  courseName: string;
  credits: number;
  enrolledCount: number;
  capacity: number;
  gradedCount: number;
  locked: boolean;
  /** Gđ 13 — CHỈ có ở lớp PĐT đã hủy (backend xếp các lớp này CUỐI danh sách) */
  cancelled?: boolean;
};

export type RosterRow = {
  studentId: string;
  studentCode: string;
  fullName: string;
  className: string;
  attendance: number | null;
  midterm: number | null;
  final: number | null;
  finalScore: number | null;
  letter: string | null;
};

export type SectionRoster = {
  section: { id: string; code: string; courseCode: string; courseName: string; credits: number; semesterCode: string };
  weights: typeof DEFAULT_WEIGHTS;
  locked: boolean;
  rows: RosterRow[];
};

export async function listLecturerSections(_actor: CurrentUser): Promise<{ semesterCode: string | null; items: LecturerSectionRow[] }> {
  return apiGet<{ semesterCode: string | null; items: LecturerSectionRow[] }>("/lecturer/sections");
}

export async function getSectionRoster(_actor: CurrentUser, sectionId: string): Promise<SectionRoster | null> {
  // Lớp của GV khác → backend 404 NOT_FOUND → null (chống IDOR, không lộ id)
  return apiGetOrNull<SectionRoster>(`/lecturer/sections/${seg(sectionId)}`);
}

/**
 * Danh sách lớp + điểm cho PHÒNG ĐÀO TẠO (T4.06 — xuất CSV): xem được MỌI lớp, nhưng chỉ khi đúng vai trò admin.
 * (Server Action / route gọi thêm requireRole("admin") ở dòng đầu — đây là lớp phòng thủ thứ 2.)
 */
export async function getSectionRosterForAdmin(_actor: CurrentUser, sectionId: string): Promise<SectionRoster | null> {
  return apiGetOrNull<SectionRoster>(`/admin/class-sections/${seg(sectionId)}/roster`);
}

/* T6.05 gói D: lưu/khóa điểm gọi FastAPI (`grade_service.py`): chỉ lớp có `lecturerId` của CHÍNH giảng viên (lớp người
 * khác → NOT_FOUND như không tồn tại), mọi thay đổi trong 1 transaction + AuditLog, khóa = công bố → thông báo SV. */

/** Lưu điểm (cho phép lưu dở: ô trống = null). Bỏ qua dòng không đổi. */
export async function saveGrades(_actor: CurrentUser, sectionId: string, input: GradeSheetInput): Promise<ServiceResult<{ saved: number }>> {
  return apiSend<{ saved: number }>("PUT", `/lecturer/sections/${seg(sectionId)}/grades`, input);
}

/** Khóa bảng điểm: chỉ khi MỌI sinh viên của lớp đã đủ 3 điểm thành phần. */
export async function lockGrades(_actor: CurrentUser, sectionId: string): Promise<ServiceResult<{ locked: number }>> {
  return apiSend<{ locked: number }>("POST", `/lecturer/sections/${seg(sectionId)}/lock`);
}

/** Định dạng tệp CSV ở `src/lib/roster-csv.ts` (hàm thuần — kiểm bằng vitest). */
export { rosterToCsv } from "@/lib/roster-csv";
