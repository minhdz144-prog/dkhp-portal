import { formatDateTimeVN, pass, violate, type PeriodInfo, type RuleResult, type StudentInfo } from "./types";

/**
 * LUẬT 1 — Chỉ đăng ký trong thời gian mở đợt, và chỉ khi sinh viên thuộc đối tượng của đợt.
 * Khoảng thời gian là nửa mở [openAt, closeAt): đúng `closeAt` là đã đóng.
 */

export function isStudentEligible(period: PeriodInfo, student: StudentInfo): boolean {
  const cohortOk = period.targetCohorts.length === 0 || period.targetCohorts.includes(student.cohort);
  const majorOk = period.targetMajorIds.length === 0 || period.targetMajorIds.includes(student.majorId);
  return cohortOk && majorOk;
}

export type PeriodPick = { ok: true; period: PeriodInfo } | Extract<RuleResult, { ok: false }>;

/**
 * Chọn đợt đăng ký đang mở áp dụng cho sinh viên trong số các đợt của học kỳ.
 * Nếu không có đợt nào hợp lệ, trả lý do CỤ THỂ nhất để sinh viên biết phải làm gì:
 * chưa đến giờ mở (kèm giờ mở gần nhất) > không thuộc đối tượng > đã đóng.
 */
export function pickOpenPeriod(periods: PeriodInfo[], student: StudentInfo, now: Date): PeriodPick {
  if (student.status !== "dang-hoc") {
    return { ok: false, code: "NOT_ELIGIBLE", message: "Chỉ sinh viên đang học mới được đăng ký học phần." };
  }
  if (periods.length === 0) {
    return { ok: false, code: "PERIOD_NOT_FOUND", message: "Học kỳ này chưa có đợt đăng ký học phần." };
  }

  const eligible = periods.filter((p) => isStudentEligible(p, student));
  const open = eligible.find((p) => p.openAt <= now && now < p.closeAt);
  if (open) return { ok: true, period: open };

  const upcoming = eligible.filter((p) => now < p.openAt).sort((a, b) => a.openAt.getTime() - b.openAt.getTime())[0];
  if (upcoming) {
    return {
      ok: false,
      code: "PERIOD_NOT_OPEN",
      message: `Chưa đến thời gian đăng ký. ${upcoming.name} mở lúc ${formatDateTimeVN(upcoming.openAt)}.`,
    };
  }
  if (eligible.length === 0) {
    return { ok: false, code: "NOT_ELIGIBLE", message: "Bạn không thuộc đối tượng của đợt đăng ký đang mở (khóa/ngành)." };
  }
  return { ok: false, code: "PERIOD_CLOSED", message: "Đợt đăng ký học phần đã kết thúc." };
}

/**
 * Hủy được khi CÓ ÍT NHẤT 1 đợt (áp dụng cho sinh viên) đang trong hạn hủy.
 * Không có đợt nào → báo theo đợt đã mở gần nhất (thường là "đã hết hạn hủy").
 */
export function checkCancelAllowed(periods: PeriodInfo[], student: StudentInfo, now: Date): RuleResult {
  const eligible = periods.filter((p) => isStudentEligible(p, student));
  if (eligible.length === 0) return violate("PERIOD_NOT_FOUND", "Không có đợt đăng ký nào cho phép hủy học phần.");
  if (eligible.some((p) => checkCancelWindow(p, now).ok)) return pass();
  const started = eligible.filter((p) => p.openAt <= now).sort((a, b) => b.openAt.getTime() - a.openAt.getTime());
  return checkCancelWindow(started[0] ?? eligible[0], now);
}

/** Hạn hủy đăng ký: `cancelDeadline` (nếu có), mặc định bằng `closeAt`. Đúng hạn là hết hạn. */
export function checkCancelWindow(period: PeriodInfo, now: Date): RuleResult {
  const deadline = period.cancelDeadline ?? period.closeAt;
  if (now < period.openAt) return violate("PERIOD_NOT_OPEN", "Đợt đăng ký chưa mở.");
  if (now >= deadline) {
    return violate("CANCEL_DEADLINE_PASSED", `Đã hết hạn hủy đăng ký (hạn chót ${formatDateTimeVN(deadline)}).`);
  }
  return pass();
}
