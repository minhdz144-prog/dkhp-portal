import { pass, violate, type RuleResult } from "./types";

/**
 * LUẬT 6 — Sĩ số không vượt `capacity`.
 *
 * ⚠ Hàm này chỉ là kiểm tra SỚM để báo lỗi nhanh / hiển thị "Đã đầy" trên giao diện.
 * Đảm bảo THẬT nằm ở `enrollment.service`: cập nhật nguyên tử có điều kiện
 *   updateOne({ _id, status: "open", $expr: { $lt: ["$enrolledCount", "$capacity"] } }, { $inc: { enrolledCount: 1 } })
 * vì giữa lúc đọc sĩ số và lúc ghi, người khác có thể đã lấy chỗ cuối cùng.
 */

export const CLASS_FULL_MESSAGE = "Lớp đã đủ sĩ số. Vui lòng chọn lớp khác.";

export function checkCapacity(section: { enrolledCount: number; capacity: number }): RuleResult {
  if (section.enrolledCount < section.capacity) return pass();
  return violate("CLASS_FULL", CLASS_FULL_MESSAGE);
}

/** Số chỗ còn trống (không âm) — cho giao diện. */
export function seatsLeft(section: { enrolledCount: number; capacity: number }): number {
  return Math.max(0, section.capacity - section.enrolledCount);
}
