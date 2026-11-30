import { toCsv } from "@/lib/csv";
import type { SectionRoster } from "@/server/services/grade.service";

/** Danh sách lớp + điểm → CSV (T4.06). Cột theo bảng điểm giảng viên đang nhập; ô trống = chưa có điểm. */
export function rosterToCsv(roster: SectionRoster): string {
  const { section, weights } = roster;
  const pct = (w: number) => `${w}%`; // trọng số lưu theo phần trăm (10/30/60)
  return toCsv([
    [`Lớp ${section.code} — ${section.courseCode} ${section.courseName} (${section.credits} TC) — học kỳ ${section.semesterCode}`],
    [
      "STT",
      "MSSV",
      "Họ và tên",
      "Lớp sinh hoạt",
      `Chuyên cần (${pct(weights.attendance)})`,
      `Giữa kỳ (${pct(weights.midterm)})`,
      `Cuối kỳ (${pct(weights.final)})`,
      "Tổng kết",
      "Điểm chữ",
    ],
    ...roster.rows.map((r, i) => [i + 1, r.studentCode, r.fullName, r.className, r.attendance, r.midterm, r.final, r.finalScore, r.letter]),
  ]);
}
