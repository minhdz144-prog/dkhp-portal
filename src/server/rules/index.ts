import { checkCapacity } from "./capacity";
import { checkCreditLimit, type CreditLimits } from "./credit-limit";
import { checkDuplicateCourse } from "./duplicate-course";
import { checkPrerequisites, type BestScores, type PrerequisiteRequirement } from "./prerequisites";
import { checkScheduleConflict } from "./schedule-conflict";
import type { RuleResult, RuleViolation, SectionInfo, Slot } from "./types";

export * from "./types";
export * from "./registration-window";
export * from "./prerequisites";
export * from "./schedule-conflict";
export * from "./credit-limit";
export * from "./duplicate-course";
export * from "./capacity";
export * from "./schedule-builder";

/** Một lớp sinh viên ĐÃ đăng ký trong học kỳ. */
export type EnrolledSection = {
  classSectionId: string;
  classCode: string;
  courseId: string;
  courseName: string;
  credits: number;
  schedule: Slot[];
};

export type RegistrationContext = {
  section: SectionInfo;
  prerequisites: PrerequisiteRequirement[];
  scores: BestScores;
  enrolled: EnrolledSection[];
  limits: CreditLimits;
  /**
   * Chỗ đã được GIỮ bằng cập nhật nguyên tử `$expr enrolledCount < capacity` trước transaction (T3.07)
   * → luật 6 đã được đảm bảo ở tầng DB, không xét lại theo `enrolledCount` (số này đã gồm chính chỗ vừa giữ).
   */
  seatHeld?: boolean;
};

/**
 * Chạy luật 2–6 cho 1 lớp (luật 1 — thời gian đợt — xét riêng bằng `pickOpenPeriod` vì service cần
 * biết đợt nào đang áp dụng). Trả về TẤT CẢ vi phạm theo thứ tự cố định, không dừng ở lỗi đầu tiên:
 * màn hình đăng ký hiển thị đủ lý do, service dùng vi phạm đầu tiên làm thông báo chính.
 *
 * Thứ tự: lớp còn mở → đã đăng ký/trùng học phần → tiên quyết → trùng lịch → tín chỉ → sĩ số.
 * (Sĩ số để cuối vì là điều kiện "tạm thời" — có thể có chỗ khi người khác hủy.)
 */
export function evaluateRegistration(ctx: RegistrationContext): RuleViolation[] {
  const { section } = ctx;
  const results: RuleResult[] = [];

  if (section.status !== "open") {
    results.push({ ok: false, code: "CLASS_NOT_AVAILABLE", message: `Lớp ${section.code} đã bị hủy, không nhận đăng ký.` });
  }

  const duplicate = checkDuplicateCourse(
    { classSectionId: section.id, courseId: section.courseId, courseCode: section.courseCode },
    ctx.enrolled.map((e) => ({ classSectionId: e.classSectionId, classCode: e.classCode, courseId: e.courseId })),
  );
  results.push(duplicate);
  // Đã đăng ký đúng lớp này → các luật còn lại không còn ý nghĩa (sẽ báo "trùng lịch với chính nó")
  if (!duplicate.ok && duplicate.code === "ALREADY_ENROLLED") return toViolations(results);

  results.push(checkPrerequisites(ctx.prerequisites, ctx.scores));
  results.push(
    checkScheduleConflict(
      { code: section.code, courseName: section.courseName, schedule: section.schedule },
      ctx.enrolled.map((e) => ({ code: e.classCode, courseName: e.courseName, schedule: e.schedule })),
    ),
  );
  const currentCredits = ctx.enrolled.reduce((sum, e) => sum + e.credits, 0);
  results.push(checkCreditLimit(currentCredits, section.credits, ctx.limits));
  if (!ctx.seatHeld) results.push(checkCapacity(section));

  return toViolations(results);
}

function toViolations(results: RuleResult[]): RuleViolation[] {
  return results.flatMap((r) => (r.ok ? [] : [{ code: r.code, message: r.message }]));
}
