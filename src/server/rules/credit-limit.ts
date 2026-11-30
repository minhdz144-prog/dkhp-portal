import { pass, violate, type RuleResult } from "./types";

/**
 * LUẬT 4 — Tổng tín chỉ trong học kỳ nằm trong [minCredits, maxCredits].
 *
 * - Mức TỐI ĐA được chặn cứng ngay khi đăng ký.
 * - Mức TỐI THIỂU KHÔNG chặn từng lần đăng ký (sinh viên luôn bắt đầu từ 0 tín chỉ, chặn cứng
 *   thì không ai đăng ký được môn đầu tiên) → chỉ CẢNH BÁO (`creditStatus().belowMin`) trên màn hình
 *   đăng ký và khi hủy; Phòng Đào tạo xem danh sách SV dưới mức tối thiểu sau khi đóng đợt.
 */

export type CreditLimits = { minCredits: number; maxCredits: number };

export function checkCreditLimit(currentCredits: number, addingCredits: number, limits: CreditLimits): RuleResult {
  const total = currentCredits + addingCredits;
  if (total <= limits.maxCredits) return pass();
  return violate(
    "CREDIT_LIMIT_EXCEEDED",
    `Vượt số tín chỉ tối đa: đã đăng ký ${currentCredits} + ${addingCredits} = ${total} tín chỉ, ` +
      `tối đa ${limits.maxCredits} tín chỉ/học kỳ.`,
  );
}

export function creditStatus(totalCredits: number, limits: CreditLimits) {
  return {
    total: totalCredits,
    belowMin: totalCredits < limits.minCredits,
    remaining: Math.max(0, limits.maxCredits - totalCredits),
  };
}
