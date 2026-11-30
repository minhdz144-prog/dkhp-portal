/**
 * Kiểu dữ liệu chung của các LUẬT ĐĂNG KÝ HỌC PHẦN (CLAUDE.md mục 6).
 *
 * Nguyên tắc: mọi luật là HÀM THUẦN — chỉ nhận dữ liệu đã đọc sẵn (id dạng chuỗi, Date),
 * không import Mongoose, không đọc DB, không đọc đồng hồ hệ thống (thời điểm `now` truyền vào).
 * Nhờ vậy unit test được mọi trường hợp biên mà không cần DB.
 */

export type RuleViolationCode =
  | "PERIOD_NOT_FOUND"
  | "PERIOD_NOT_OPEN"
  | "PERIOD_CLOSED"
  | "NOT_ELIGIBLE"
  | "CANCEL_DEADLINE_PASSED"
  | "CLASS_NOT_AVAILABLE"
  | "PREREQUISITE_NOT_MET"
  | "SCHEDULE_CONFLICT"
  | "CREDIT_LIMIT_EXCEEDED"
  | "ALREADY_ENROLLED"
  | "NOT_ENROLLED"
  | "DUPLICATE_COURSE"
  | "CLASS_FULL";

export type RuleViolation = { code: RuleViolationCode; message: string };

export type RuleResult = { ok: true } | ({ ok: false } & RuleViolation);

export const pass = (): RuleResult => ({ ok: true });
export const violate = (code: RuleViolationCode, message: string): RuleResult => ({ ok: false, code, message });

/** Một buổi học (giống `ScheduleSlot` của model nhưng không phụ thuộc Mongoose). */
export type Slot = {
  dayOfWeek: number; // 2 = Thứ 2 … 8 = Chủ nhật
  startPeriod: number;
  endPeriod: number;
  weeks: number[];
};

/** Lớp học phần ở dạng tối thiểu mà các luật cần. */
export type SectionInfo = {
  id: string;
  code: string;
  courseId: string;
  courseCode: string;
  courseName: string;
  credits: number;
  capacity: number;
  enrolledCount: number;
  status: "open" | "cancelled";
  schedule: Slot[];
};

export type PeriodInfo = {
  id: string;
  name: string;
  openAt: Date;
  closeAt: Date;
  cancelDeadline: Date | null;
  targetCohorts: number[];
  targetMajorIds: string[];
};

export type StudentInfo = {
  id: string;
  cohort: number;
  majorId: string;
  status: string;
};

/** Định dạng ngày giờ theo giờ Việt Nam cho thông báo lỗi, ví dụ "08:00 16/11/2026". */
export function formatDateTimeVN(date: Date): string {
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour12: false,
  })
    .format(date)
    .replace(",", "");
}

/** "Thứ 2" … "Thứ 7", "Chủ nhật". */
export function dayLabel(dayOfWeek: number): string {
  return dayOfWeek === 8 ? "Chủ nhật" : `Thứ ${dayOfWeek}`;
}
