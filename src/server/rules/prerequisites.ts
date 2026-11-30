import { pass, violate, type RuleResult } from "./types";

/**
 * LUẬT 2 — Học phần tiên quyết phải ĐẠT: điểm tổng kết cao nhất (qua các lần học) ≥ ngưỡng `minScore`.
 * Chưa có điểm (đang học, chưa nhập điểm) = chưa đạt.
 */

export type PrerequisiteRequirement = { courseId: string; code: string; name: string; minScore: number };

/** Map courseId → điểm tổng kết CAO NHẤT của sinh viên (học lại / cải thiện lấy lần tốt nhất). */
export type BestScores = Map<string, number>;

export function buildBestScores(grades: { courseId: string; finalScore: number | null | undefined }[]): BestScores {
  const best: BestScores = new Map();
  for (const g of grades) {
    if (g.finalScore === null || g.finalScore === undefined) continue;
    const current = best.get(g.courseId);
    if (current === undefined || g.finalScore > current) best.set(g.courseId, g.finalScore);
  }
  return best;
}

export function checkPrerequisites(requirements: PrerequisiteRequirement[], scores: BestScores): RuleResult {
  const missing = requirements.filter((r) => {
    const score = scores.get(r.courseId);
    return score === undefined || score < r.minScore;
  });
  if (missing.length === 0) return pass();

  const detail = missing
    .map((r) => {
      const score = scores.get(r.courseId);
      const status = score === undefined ? "chưa có điểm" : `điểm ${score}`;
      return `${r.code} ${r.name} (cần ≥ ${r.minScore}, ${status})`;
    })
    .join("; ");
  return violate("PREREQUISITE_NOT_MET", `Chưa đạt học phần tiên quyết: ${detail}.`);
}
