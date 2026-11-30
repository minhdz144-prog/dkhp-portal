/**
 * Học kỳ thứ mấy của một khóa (1, 2, …) tại học kỳ có năm học `academicYear` ("2026-2027") và kỳ `term`.
 * Khóa nhập học tháng 9 năm `cohort`: HK1 năm học cohort–cohort+1 là học kỳ thứ 1. Học kỳ hè (3) không tính.
 */
export function semesterIndexOf(cohort: number, academicYear: string, term: number): number | null {
  const startYear = Number(academicYear.slice(0, 4));
  if (!Number.isFinite(startYear) || term === 3) return null;
  const index = (startYear - cohort) * 2 + term;
  return index >= 1 ? index : null;
}

/** Ngược của `semesterIndexOf`: học kỳ thứ `index` của khóa `cohort` → "HK2 2027–2028". */
export function termLabelOf(cohort: number, index: number): string {
  const year = cohort + Math.floor((index - 1) / 2);
  const term = ((index - 1) % 2) + 1;
  return `HK${term} ${year}–${year + 1}`;
}
