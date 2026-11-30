import { pass, violate, type RuleResult } from "./types";

/**
 * LUẬT 5 — Không đăng ký 2 lớp của cùng 1 học phần trong cùng học kỳ.
 * Kèm trường hợp IDEMPOTENT: đã đăng ký đúng lớp này rồi → mã riêng `ALREADY_ENROLLED`
 * (bấm "Đăng ký" 2 lần không phải lỗi nghiêm trọng, giao diện chỉ cần báo "đã đăng ký").
 * Tầng DB chặn thêm bằng unique index (studentId, semesterId, courseId) — phòng thủ nhiều lớp.
 */

export type EnrolledRef = { classSectionId: string; classCode: string; courseId: string };

export function checkDuplicateCourse(
  target: { classSectionId: string; courseId: string; courseCode: string },
  enrolled: EnrolledRef[],
): RuleResult {
  if (enrolled.some((e) => e.classSectionId === target.classSectionId)) {
    return violate("ALREADY_ENROLLED", "Bạn đã đăng ký lớp này rồi.");
  }
  const sameCourse = enrolled.find((e) => e.courseId === target.courseId);
  if (sameCourse) {
    return violate(
      "DUPLICATE_COURSE",
      `Bạn đã đăng ký học phần ${target.courseCode} ở lớp ${sameCourse.classCode}. Hãy hủy lớp đó trước nếu muốn đổi lớp.`,
    );
  }
  return pass();
}
