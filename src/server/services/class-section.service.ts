import { apiGet, apiSend, seg } from "@/lib/api/server";
import type { CurrentUser } from "@/lib/auth-guard";
import type { Slot } from "@/server/rules";
import type { CancelProgress } from "@/lib/class-cancel/cancel-loop";
import type { CancelReason } from "@/lib/class-cancel/reasons";
import type { ServiceResult } from "@/types/result";
import type { ClassCancelData } from "@/validations/class-cancel";
import type { ClassSectionData, ClassSectionListQuery } from "@/validations/class-section";
import type { Paginated } from "./course.service";

/* T6.04 (đọc, đối chiếu golden master) + T6.05 (ghi): mọi hàm của tệp này gọi backend FastAPI. */

/**
 * NGHIỆP VỤ LỚP HỌC PHẦN (T1.15) — theo MẪU course.service.ts, thêm các ràng buộc:
 *  - mã lớp bắt đầu bằng mã học phần; không trùng mã trong học kỳ (unique index)
 *  - giảng viên không dạy 2 lớp cùng giờ; phòng không bị xếp 2 lớp cùng giờ (dùng `slotsConflict` của luật 3)
 *  - giảm sĩ số tối đa: cập nhật CÓ ĐIỀU KIỆN `enrolledCount ≤ capacity mới` → an toàn khi SV đang đăng ký đồng thời
 *  - không đổi học kỳ/học phần, không xóa khi lớp đã có sinh viên
 */

export type ScheduleSlotRow = Slot & { room: string };

export type ClassSectionRow = {
  id: string;
  code: string;
  semesterId: string;
  courseId: string;
  courseCode: string;
  courseName: string;
  credits: number;
  lecturerId: string | null;
  lecturerName: string | null;
  capacity: number;
  enrolledCount: number;
  minToOpen: number;
  status: "open" | "cancelled";
  schedule: ScheduleSlotRow[];
  /** số SV trong danh sách chờ (T5.05) — gợi ý PĐT tăng sĩ số / mở thêm lớp */
  waitingCount: number;
  /** Gđ 13 — CHỈ có ở lớp đã hủy: lý do + ai hủy, lúc nào */
  cancellation?: { reason: CancelReason; reasonLabel: string; note: string; at: string | null; byUsername: string | null };
  /** Gđ 13 — CHỈ có ở lớp đã hủy: còn SV / người chờ / chỗ đang giữ chưa dọn ("đang hủy dở") */
  pending?: boolean;
};

/** Gđ 13 — hủy lớp được lúc này không (CÙNG điều kiện của lệnh hủy ở backend; trang KHÔNG tự tính giờ). */
export type CancelWindow = { allowed: true } | { allowed: false; code: string; message: string; fromAt: string | null };

export type ClassListView = "all" | "below_min" | "cancelled";
const VIEW_OF_LOC = { "duoi-toi-thieu": "below_min", "da-huy": "cancelled" } as const;

export type LecturerOption = { id: string; code: string; name: string };


/** Học kỳ đang xem: theo tham số, mặc định học kỳ hiện tại, nếu không có thì học kỳ mới nhất. */
export async function resolveSemesterId(semesterId?: string): Promise<string | null> {
  return apiGet<string | null>("/admin/semester-resolve", { query: { semesterId } });
}

export async function listClassSections(query: ClassSectionListQuery & { semesterId: string }): Promise<Paginated<ClassSectionRow>> {
  const view: ClassListView = query.loc ? VIEW_OF_LOC[query.loc] : "all";
  return apiGet<Paginated<ClassSectionRow>>("/admin/class-sections", {
    query: { semesterId: query.semesterId, q: query.q, page: query.page, pageSize: query.pageSize, ...(view === "all" ? {} : { view }) },
  });
}

export async function listLecturerOptions(): Promise<LecturerOption[]> {
  return apiGet<LecturerOption[]>("/admin/lecturer-options");
}

/* ═══════════════════ GHI — backend FastAPI (T6.05 gói B, `class_section_service.py`) ═══════════════════
 * Cùng thiết kế bản TS cũ: chặn trùng giờ GV/phòng (dùng lại `slots_conflict` của luật 3), giảm sĩ số bằng cập nhật có
 * điều kiện `enrolledCount ≤ capacity` (nguyên tử), tăng sĩ số → đôn hàng chờ, "Đồng bộ sĩ số" chỉ hạ lớp yên ≥ 5 phút
 * (compare-and-set). Kiểm chứng: pytest `tests/admin/test_class_section_writes.py` + 4 mutation.
 */

/** Lớp phải "yên" ít nhất bằng khoảng này mới được hạ sĩ số (giá trị thật nằm ở backend: `RECONCILE_QUIET`). */
export const RECONCILE_QUIET_MS = 5 * 60_000;

export type ReconcileResult = {
  checked: number;
  fixed: { code: string; before: number; after: number }[];
  /** lớp đang lệch nhưng vừa có thay đổi gần đây (có thể đang có người đăng ký) → để lần sau */
  skippedBusy: number;
};

export async function saveClassSection(id: string | null, data: ClassSectionData, _actor: CurrentUser): Promise<ServiceResult<{ id: string }>> {
  return id === null ? apiSend("POST", "/admin/class-sections", data) : apiSend("PUT", `/admin/class-sections/${seg(id)}`, data);
}

export async function deleteClassSection(id: string, _actor: CurrentUser): Promise<ServiceResult<{ id: string }>> {
  return apiSend<{ id: string }>("DELETE", `/admin/class-sections/${seg(id)}`);
}

/* ═══════════════════ HỦY LỚP (Gđ 13, `class_cancel_service.py`) ═══════════════════
 * 2 lệnh: (1) đổi `open → cancelled` nguyên tử (CAS kèm sĩ số lúc xem) — (2) "dọn tiếp" gọi lại tới khi xong (khóa thuê theo
 * lớp, KHÔNG gửi lý do: máy chủ dùng lý do đã lưu). Vòng lặp ở trình duyệt: `src/lib/class-cancel/cancel-loop.ts`.
 */

export async function getCancelWindow(semesterId: string): Promise<CancelWindow> {
  return apiGet<CancelWindow>("/admin/class-sections/cancel-window", { query: { semesterId } });
}

export async function cancelClassSection(id: string, data: ClassCancelData): Promise<ServiceResult<{ classCode: string; enrolledAt: number }>> {
  return apiSend("POST", `/admin/class-sections/${seg(id)}/cancel`, data);
}

export async function continueCancel(id: string): Promise<ServiceResult<CancelProgress>> {
  return apiSend<CancelProgress>("POST", `/admin/class-sections/${seg(id)}/cancel/continue`);
}

/** ĐỒNG BỘ SĨ SỐ (T3.07): đưa `enrolledCount` về đúng số Enrollment; chỗ rò thu hồi → ưu tiên người chờ (T5.05). */
export async function reconcileSeatCounts(semesterId: string, _actor: CurrentUser, _now?: Date): Promise<ServiceResult<ReconcileResult>> {
  return apiSend<ReconcileResult>("POST", `/admin/semesters/${seg(semesterId)}/reconcile-seats`);
}
