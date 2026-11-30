/**
 * LÝ DO HỦY LỚP (Gđ 13) — chọn sẵn, ≡ `REASON_LABEL` của backend (`backend/app/services/class_cancel_common.py`;
 * `tests/unit/class-cancel.test.ts` đọc tệp Python và so). Đổi 1 nơi phải đổi nơi kia.
 */
export const CANCEL_REASONS = [
  { value: "below_min", label: "Không đủ sĩ số tối thiểu" },
  { value: "lecturer_unavailable", label: "Giảng viên không thể giảng dạy" },
  { value: "room_unavailable", label: "Không bố trí được phòng học" },
  { value: "other", label: "Lý do khác" },
] as const;

export type CancelReason = (typeof CANCEL_REASONS)[number]["value"];

export const CANCEL_REASON_VALUES = CANCEL_REASONS.map((r) => r.value) as [CancelReason, ...CancelReason[]];

export function reasonLabel(reason: string): string {
  return CANCEL_REASONS.find((r) => r.value === reason)?.label ?? "Lý do khác";
}

/** Ghi chú tối đa (UTF-16, như backend) + tối thiểu khi chọn "Lý do khác". */
export const NOTE_MAX = 200;
export const OTHER_NOTE_MIN = 5;
/** Hủy hàng loạt tối đa bao nhiêu lớp 1 lần (bấm nhầm không hoàn tác được — red team RT3). */
export const BULK_MAX = 30;
