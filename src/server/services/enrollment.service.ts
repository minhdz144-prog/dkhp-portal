import type { CurrentUser } from "@/lib/auth-guard";
import { apiSend, seg } from "@/lib/api/server";
import type { ServiceResult } from "@/types/result";

/**
 * NGHIỆP VỤ ĐĂNG KÝ / HỦY HỌC PHẦN (CLAUDE.md mục 6) — phần lõi của khóa luận.
 *
 * Từ T6.03 chạy ở backend FastAPI: `backend/app/services/enrollment_service.py` (thiết kế "giữ chỗ trước, transaction
 * sau" T3.07 + danh sách chờ T5.05 — xem docstring ở đó). Từ T6.05 phần đôn chỗ khi PĐT tăng sĩ số / đồng bộ sĩ số cũng
 * ở backend (`fill_from_waitlist`) → tệp này chỉ còn facade gọi API, giữ nguyên tên hàm + kiểu cho Server Action.
 *
 * BẤT BIẾN: count(Enrollment) ≤ enrolledCount ≤ capacity ở MỌI thời điểm.
 */

export type RegisterResult = {
  enrollmentId: string;
  classCode: string;
  courseCode: string;
  totalCredits: number;
  minCredits: number;
  belowMinCredits: boolean;
};

export type CancelResult = { classCode: string; totalCredits: number; minCredits: number; belowMinCredits: boolean };

/* ═══════════════════ ĐĂNG KÝ / HỦY / DANH SÁCH CHỜ — backend FastAPI (T6.03) ═══════════════════
 * Thân hàm gọi `backend/app/services/enrollment_service.py` (cùng thiết kế, cùng mã lỗi + câu tiếng Việt; kiểm chứng
 * bằng pytest port 1:1 từ check-enrollment + mutation test). Giữ NGUYÊN tên hàm, tham số và kiểu trả về → Server Action
 * và giao diện không phải sửa. `actor`/`now` không gửi đi: backend lấy người dùng từ phiên (cookie) + RBAC
 * `require_role("student")`, và dùng giờ máy chủ.
 */

export type WaitlistJoinResult = { classCode: string; position: number; total: number };

/** Đăng ký 1 lớp học phần cho sinh viên đang đăng nhập. */
export async function registerClass(_actor: CurrentUser, classSectionId: string, _now?: Date): Promise<ServiceResult<RegisterResult>> {
  return apiSend<RegisterResult>("POST", "/me/enrollments", { classSectionId });
}

/** Hủy đăng ký 1 lớp (trong hạn hủy) — lớp có người chờ thì chỗ được CHUYỂN cho người đầu hàng. */
export async function cancelEnrollment(_actor: CurrentUser, classSectionId: string, _now?: Date): Promise<ServiceResult<CancelResult>> {
  return apiSend<CancelResult>("DELETE", `/me/enrollments/${seg(classSectionId)}`);
}

/** Vào danh sách chờ: chỉ khi lớp ĐẦY, trong thời gian đợt, và SV đạt luật 1–5 với lớp này. */
export async function joinWaitlist(_actor: CurrentUser, classSectionId: string, _now?: Date): Promise<ServiceResult<WaitlistJoinResult>> {
  return apiSend<WaitlistJoinResult>("POST", "/me/waitlist", { classSectionId });
}

/** Rời danh sách chờ (chính SV). */
export async function leaveWaitlist(_actor: CurrentUser, classSectionId: string): Promise<ServiceResult<{ classCode: string }>> {
  return apiSend<{ classCode: string }>("DELETE", `/me/waitlist/${seg(classSectionId)}`);
}
