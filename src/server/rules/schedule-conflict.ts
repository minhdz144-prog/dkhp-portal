import { dayLabel, pass, violate, type RuleResult, type Slot } from "./types";

/**
 * LUẬT 3 — Không trùng lịch. Hai buổi học trùng khi thỏa CẢ 3 điều kiện:
 *  (1) cùng thứ, (2) khoảng tiết giao nhau, (3) có ít nhất 1 tuần học chung.
 * Điều kiện (3) cho phép 2 lớp học cách tuần (tuần lẻ / tuần chẵn) dùng chung khung giờ.
 */

/** Hai đoạn [a1, a2] và [b1, b2] (bao gồm 2 đầu) giao nhau ⇔ a1 ≤ b2 và b1 ≤ a2. */
export function periodsOverlap(a: Slot, b: Slot): boolean {
  return a.startPeriod <= b.endPeriod && b.startPeriod <= a.endPeriod;
}

export function sharedWeeks(a: Slot, b: Slot): number[] {
  const weeks = new Set(a.weeks);
  return [...new Set(b.weeks)].filter((w) => weeks.has(w)).sort((x, y) => x - y);
}

export function slotsConflict(a: Slot, b: Slot): boolean {
  return a.dayOfWeek === b.dayOfWeek && periodsOverlap(a, b) && sharedWeeks(a, b).length > 0;
}

export type ScheduledSection = { code: string; courseName: string; schedule: Slot[] };

export type ScheduleConflict = { with: ScheduledSection; slot: Slot; other: Slot; weeks: number[] };

/** Tìm xung đột ĐẦU TIÊN giữa lớp muốn đăng ký và các lớp đã đăng ký (null = không trùng). */
export function findScheduleConflict(target: ScheduledSection, enrolled: ScheduledSection[]): ScheduleConflict | null {
  for (const section of enrolled) {
    for (const slot of target.schedule) {
      for (const other of section.schedule) {
        if (slotsConflict(slot, other)) return { with: section, slot, other, weeks: sharedWeeks(slot, other) };
      }
    }
  }
  return null;
}

/** Khoảng tiết giao nhau của 2 buổi, ví dụ "tiết 2–3" hoặc "tiết 3". */
export function formatOverlapPeriods(a: Slot, b: Slot): string {
  const from = Math.max(a.startPeriod, b.startPeriod);
  const to = Math.min(a.endPeriod, b.endPeriod);
  return from === to ? `tiết ${from}` : `tiết ${from}–${to}`;
}

/** Rút gọn danh sách tuần cho thông báo: [1,2,3,5,7,8] → "1–3, 5, 7–8". */
export function formatWeeks(weeks: number[]): string {
  const parts: string[] = [];
  for (let i = 0; i < weeks.length; i++) {
    let j = i;
    while (j + 1 < weeks.length && weeks[j + 1] === weeks[j] + 1) j++;
    parts.push(i === j ? `${weeks[i]}` : `${weeks[i]}–${weeks[j]}`);
    i = j;
  }
  return parts.join(", ");
}

export function checkScheduleConflict(target: ScheduledSection, enrolled: ScheduledSection[]): RuleResult {
  const conflict = findScheduleConflict(target, enrolled);
  if (!conflict) return pass();
  const { slot, other } = conflict;
  return violate(
    "SCHEDULE_CONFLICT",
    `Trùng lịch với lớp ${conflict.with.code} (${conflict.with.courseName}): ${dayLabel(slot.dayOfWeek)}, ` +
      `${formatOverlapPeriods(slot, other)}, tuần ${formatWeeks(conflict.weeks)}.`,
  );
}
