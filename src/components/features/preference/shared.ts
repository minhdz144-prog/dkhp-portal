import { dayLabel, type Slot } from "@/server/rules";
import type { PublicRun } from "@/server/services/preference.service";
import type { TimetableItem } from "@/types/timetable";

/** Phần trình bày dùng chung của trang Nguyện vọng (Gđ 12) — hàm thuần, dùng được ở Server lẫn Client Component. */

export function scheduleText(schedule: Slot[]): string {
  return schedule.length ? schedule.map((s) => `${dayLabel(s.dayOfWeek)} tiết ${s.startPeriod}–${s.endPeriod}`).join(", ") : "Chưa có lịch";
}

/** Lớp được chia (xem trước / kết quả) → ô thời khóa biểu tuần. */
export function toTimetableItems(
  picks: { sectionId: string; sectionCode: string; courseCode: string; courseName: string; schedule: (Slot & { room?: string })[] }[],
): TimetableItem[] {
  return picks.flatMap((p) =>
    p.schedule.map((slot, i) => ({
      key: `${p.sectionId}-${i}`,
      courseCode: p.courseCode,
      title: p.courseName,
      subtitle: [p.sectionCode, slot.room].filter(Boolean).join(" · "),
      dayOfWeek: slot.dayOfWeek,
      startPeriod: slot.startPeriod,
      endPeriod: slot.endPeriod,
      weeks: slot.weeks,
      tone: "planned" as const,
    })),
  );
}

/** Nhóm ưu tiên: `cohort` → nhóm = khóa (khóa nhỏ xếp trước); `none` → cả đợt 1 nhóm (tier 0). */
export function tierLabel(tier: number): string {
  return tier === 0 ? "Cả đợt chung 1 nhóm" : `Khóa ${tier}`;
}

export function randomnessText(r: PublicRun["randomness"], at: (iso: string) => string): string {
  if (r.mode === "drand" && r.round) return `drand vòng ${r.round}${r.roundTime ? ` (≈ ${at(r.roundTime)})` : ""}`;
  if (r.mode === "fake") return "Số ngẫu nhiên của môi trường thử nghiệm";
  return "Không dùng số ngẫu nhiên công cộng — đảm bảo yếu hơn (chỉ dựa vào mã cam kết)";
}

/** Bỏ dấu + chữ thường để tìm "co so du lieu" ra "Cơ sở dữ liệu". */
export function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();
}
