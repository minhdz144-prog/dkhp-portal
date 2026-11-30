/**
 * Gán màu cố định cho mỗi học phần trên thời khóa biểu: cùng mã HP → luôn cùng màu,
 * ở mọi màn hình và mọi lần tải. Dùng hash FNV-1a (nhanh, phân bố đều) rồi lấy dư 8.
 */
export const COURSE_COLOR_CLASSES = [
  "bg-course-1",
  "bg-course-2",
  "bg-course-3",
  "bg-course-4",
  "bg-course-5",
  "bg-course-6",
  "bg-course-7",
  "bg-course-8",
] as const;

export function courseColorIndex(courseCode: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < courseCode.length; i++) {
    hash ^= courseCode.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) % COURSE_COLOR_CLASSES.length;
}

export function courseColorClass(courseCode: string): (typeof COURSE_COLOR_CLASSES)[number] {
  return COURSE_COLOR_CLASSES[courseColorIndex(courseCode)];
}
