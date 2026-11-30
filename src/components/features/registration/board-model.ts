import { creditStatus, type RuleViolation } from "@/server/rules";
import type { BoardCourse, BoardSection } from "@/server/services/registration-board.service";
import type { TimetableItem } from "@/types/timetable";

/**
 * Phần TÍNH TOÁN thuần của màn hình đăng ký (tách từ `registration-board.tsx` ở T7.03 để unit test được).
 * Chỉ là "xem trước" trên trình duyệt — khi gửi, server kiểm tra lại mọi luật (CLAUDE.md mục 6).
 */

type Limits = { minCredits: number; maxCredits: number };

/** Thời khóa biểu xem trước: lớp đã đăng ký + lớp đang chọn (đỏ nếu trùng lịch) + đánh dấu lớp VỪA đăng ký thành công. */
export function buildTimetable({
  enrolled,
  planned,
  plannedViolations,
  justEnrolled,
  courseById,
}: {
  enrolled: BoardSection[];
  planned: BoardSection[];
  plannedViolations: ReadonlyMap<string, RuleViolation[]>;
  justEnrolled: ReadonlySet<string>;
  courseById: ReadonlyMap<string, BoardCourse>;
}): TimetableItem[] {
  const toItems = (s: BoardSection, tone: TimetableItem["tone"]): TimetableItem[] => {
    const c = courseById.get(s.courseId)!;
    return s.schedule.map((slot, i) => ({
      key: `${s.id}-${i}`,
      courseCode: c.code,
      title: c.name,
      subtitle: [s.code, slot.room].filter(Boolean).join(" · "),
      dayOfWeek: slot.dayOfWeek,
      startPeriod: slot.startPeriod,
      endPeriod: slot.endPeriod,
      weeks: slot.weeks,
      tone,
      ...(justEnrolled.has(s.id) && { highlight: true }),
    }));
  };
  return [
    ...enrolled.flatMap((s) => toItems(s, "enrolled")),
    ...planned.flatMap((s) => toItems(s, plannedViolations.get(s.id)?.some((v) => v.code === "SCHEDULE_CONFLICT") ? "conflict" : "planned")),
  ];
}

/** Tổng tín chỉ (đã đăng ký + đang chọn) so với giới hạn của học kỳ — dùng chung cho thanh tín chỉ. */
export function creditSummary({
  enrolled,
  planned,
  limits,
  courseById,
}: {
  enrolled: BoardSection[];
  planned: BoardSection[];
  limits: Limits;
  courseById: ReadonlyMap<string, BoardCourse>;
}) {
  const sum = (list: BoardSection[]) => list.reduce((n, s) => n + (courseById.get(s.courseId)?.credits ?? 0), 0);
  const enrolledCredits = sum(enrolled);
  const plannedCredits = sum(planned);
  const total = enrolledCredits + plannedCredits;
  return { enrolledCredits, plannedCredits, total, overMax: total > limits.maxCredits, belowMin: creditStatus(total, limits).belowMin };
}
