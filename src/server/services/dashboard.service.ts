import { apiGet } from "@/lib/api/server";
import type { AuditAction } from "@/types/enums";

/* T6.04: các hàm ĐỌC của tệp này gọi backend FastAPI (đã đối chiếu golden master với bản TS cũ — khớp);
 * (bảng điều khiển chỉ ĐỌC — không có hàm ghi). */

/**
 * BẢNG ĐIỀU KHIỂN PHÒNG ĐÀO TẠO (T3.04) — số liệu học kỳ hiện tại, tính bằng aggregate ở DB
 * (không kéo hàng nghìn bản ghi về Node). Chỉ admin gọi (page đã requirePageUser("admin")).
 */

export type ClassAlert = { id: string; code: string; courseName: string; enrolled: number; capacity: number; minToOpen: number };

export type Dashboard = {
  semester: { id: string; code: string; name: string; minCredits: number; maxCredits: number } | null;
  stats: {
    activeStudents: number;
    registeredStudents: number;
    enrollments: number;
    openClasses: number;
    fullClasses: number;
    belowThresholdClasses: number;
    seatsUsed: number;
    seatsTotal: number;
    belowMinCreditStudents: number;
    avgCredits: number;
    /** SV đang trong danh sách chờ (T5.05) — gợi ý tăng sĩ số / mở thêm lớp */
    waiting: number;
  };
  byCohort: { cohort: number; students: number; enrollments: number }[];
  fullest: ClassAlert[];
  belowThreshold: ClassAlert[];
  recent: { id: string; action: AuditAction; actorRole: string; classCode: string | null; at: string }[];
  /** Gđ 13 — CHỈ có khi > 0: lớp đã hủy mà còn SV / người chờ / chỗ giữ chưa dọn ("đang hủy dở") */
  pendingCancellations?: { id: string; code: string }[];
};

export async function getDashboard(): Promise<Dashboard> {
  return apiGet<Dashboard>("/admin/dashboard");
}

export type AuditRow = { id: string; action: AuditAction; actorRole: string; targetType: string; summary: string; at: string };

/** Nhật ký hệ thống (AuditLog) — phân trang, lọc theo nhóm hành động. */
export async function listAuditLogs(params: { group: "all" | "enrollment" | "grade" | "admin" | "payment"; page: number; pageSize: number }): Promise<{ items: AuditRow[]; total: number; page: number; pageSize: number; pageCount: number }> {
  return apiGet("/admin/audit-logs", { query: { group: params.group, page: params.page, pageSize: params.pageSize } });
}
