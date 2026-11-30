/**
 * Quy đổi điểm theo học chế tín chỉ (thang điểm phổ biến ở các trường đại học Việt Nam,
 * Quy chế đào tạo theo Thông tư 08/2021/TT-BGDĐT): điểm thang 10 → điểm chữ → điểm hệ 4.
 * Hàm thuần — dùng chung cho seed, giảng viên nhập điểm, tính GPA (Tuần 3).
 */

export const GRADE_SCALE = [
  { min: 8.5, letter: "A", gpa4: 4.0 },
  { min: 8.0, letter: "B+", gpa4: 3.5 },
  { min: 7.0, letter: "B", gpa4: 3.0 },
  { min: 6.5, letter: "C+", gpa4: 2.5 },
  { min: 5.5, letter: "C", gpa4: 2.0 },
  { min: 5.0, letter: "D+", gpa4: 1.5 },
  { min: 4.0, letter: "D", gpa4: 1.0 },
  { min: 0, letter: "F", gpa4: 0 },
] as const;

/** Làm tròn 1 chữ số thập phân, tránh lỗi số thực (7.25 → 7.3, không ra 7.2). */
export function round1(value: number): number {
  return Math.round((value + Number.EPSILON) * 10) / 10;
}

export type ScoreWeights = { attendance: number; midterm: number; final: number };
export const DEFAULT_WEIGHTS: ScoreWeights = { attendance: 10, midterm: 30, final: 60 };

/** Điểm tổng kết = tổng (điểm thành phần × trọng số %), làm tròn 1 chữ số. Thiếu thành phần → null. */
export function computeFinalScore(
  parts: { attendance: number | null; midterm: number | null; final: number | null },
  weights: ScoreWeights = DEFAULT_WEIGHTS,
): number | null {
  if (parts.attendance === null || parts.midterm === null || parts.final === null) return null;
  return round1((parts.attendance * weights.attendance + parts.midterm * weights.midterm + parts.final * weights.final) / 100);
}

export function toLetterGrade(score: number): { letter: string; gpa4: number } {
  const row = GRADE_SCALE.find((r) => score >= r.min) ?? GRADE_SCALE[GRADE_SCALE.length - 1];
  return { letter: row.letter, gpa4: row.gpa4 };
}

/** Đạt học phần khi điểm tổng kết ≥ 4.0 (điểm D). */
export const isPassed = (score: number | null | undefined) => typeof score === "number" && score >= 4;

/** Một kết quả học phần dùng để tính điểm trung bình. */
export type GradeForGpa = { courseId: string; credits: number; finalScore: number | null };

/**
 * Điểm trung bình có trọng số tín chỉ (hệ 10 và hệ 4) — làm tròn 2 chữ số.
 * Học phần chưa có điểm bị bỏ qua. Trả null khi chưa có học phần nào có điểm.
 */
export function weightedAverage(rows: GradeForGpa[]): { gpa10: number; gpa4: number; credits: number } | null {
  const scored = rows.filter((r): r is GradeForGpa & { finalScore: number } => typeof r.finalScore === "number");
  const credits = scored.reduce((s, r) => s + r.credits, 0);
  if (credits === 0) return null;
  const sum10 = scored.reduce((s, r) => s + r.finalScore * r.credits, 0);
  const sum4 = scored.reduce((s, r) => s + toLetterGrade(r.finalScore).gpa4 * r.credits, 0);
  const round2 = (x: number) => Math.round((x + Number.EPSILON) * 100) / 100;
  return { gpa10: round2(sum10 / credits), gpa4: round2(sum4 / credits), credits };
}

/**
 * Điểm trung bình TÍCH LŨY: mỗi học phần chỉ tính LẦN ĐIỂM CAO NHẤT (học lại / cải thiện thay điểm cũ),
 * và chỉ tính học phần ĐẠT (≥ 4) — số tín chỉ tích lũy là tổng tín chỉ các học phần đạt.
 */
export function cumulativeAverage(rows: GradeForGpa[]): { gpa10: number; gpa4: number; credits: number } | null {
  const best = new Map<string, GradeForGpa & { finalScore: number }>();
  for (const r of rows) {
    if (typeof r.finalScore !== "number") continue;
    const cur = best.get(r.courseId);
    if (!cur || r.finalScore > cur.finalScore) best.set(r.courseId, { ...r, finalScore: r.finalScore });
  }
  return weightedAverage([...best.values()].filter((r) => isPassed(r.finalScore)));
}

/** Xếp loại học lực theo điểm trung bình hệ 4. */
export function academicRank(gpa4: number): string {
  if (gpa4 >= 3.6) return "Xuất sắc";
  if (gpa4 >= 3.2) return "Giỏi";
  if (gpa4 >= 2.5) return "Khá";
  if (gpa4 >= 2.0) return "Trung bình";
  if (gpa4 >= 1.0) return "Yếu";
  return "Kém";
}
