import { z } from "zod";
import { cancelNoteSchema } from "@/validations/class-cancel";
import { objectIdSchema } from "@/validations/common";

/** Học phí (Gđ 14). Tham số URL của 2 trang chỉ ĐỌC — giá trị lạ rơi về mặc định (`.catch`), không báo lỗi. */

export const TUITION_LOCS = ["tat-ca", "con-no", "da-du", "thua", "doi-soat"] as const;
export type TuitionLoc = (typeof TUITION_LOCS)[number];

/** `/sinh-vien/hoc-phi?hk=` — chọn học kỳ (mặc định: học kỳ hiện tại nếu đã có đơn giá). */
export const myTuitionQuerySchema = z.object({
  hk: objectIdSchema.optional().catch(undefined),
});

/** `/quan-tri/hoc-phi?hk=&q=&loc=&page=` — lọc + từ khóa GIỮ khi phân trang (bài học RT11 Gđ 13). */
export const tuitionAccountsQuerySchema = z.object({
  hk: objectIdSchema.optional().catch(undefined),
  q: z.string().trim().max(100).catch(""),
  loc: z.enum(TUITION_LOCS).catch("tat-ca"),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
});

export type TuitionAccountsQuery = z.infer<typeof tuitionAccountsQuerySchema>;

/** PĐT đánh dấu đã hoàn tay phần thừa (Gđ 14, P3) ≡ `TuitionRefundInput`. Ghi chú đi vào thông báo của SV → lọc như ghi chú
 *  hủy lớp (NFC, cắt 2 đầu, chặn ký tự ẩn/điều khiển, ≤ 200). `expectedAmount` = phần thừa PĐT đang xem (đổi → PREVIEW_STALE). */
export const tuitionRefundSchema = z.object({
  studentId: objectIdSchema,
  semesterId: objectIdSchema,
  expectedAmount: z.number().int().min(1, "Số tiền hoàn phải lớn hơn 0.").max(1_000_000_000),
  note: cancelNoteSchema,
});

export type TuitionRefundInput = z.input<typeof tuitionRefundSchema>;
