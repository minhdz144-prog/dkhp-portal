import { requestIdSchema } from "@/validations/password-reset";

/**
 * Chuỗi mã yêu cầu đặt lại mật khẩu (T11.04), dùng chung cho URL (`?yc=`) và ô ẩn của form: mã MỚI NHẤT đứng đầu, sau đó là các
 * mã trước ("Gửi lại mã"). Giữ mã trước vì lượt gửi lại có thể bị chặn hạn mức / thư không đi — mã trong thư cũ vẫn phải nhập
 * được, kể cả sau khi tải lại trang (review M2). Không phải bí mật: thiếu mã 8 số thì vô dụng.
 */
export const REQUEST_PARAM = "yc";
export const MAX_REQUEST_IDS = 3;
const SEPARATOR = "~"; // không có trong bảng chữ của token urlsafe

/** Chuỗi lạ ở chỗ nào thì bỏ từ chỗ đó trở đi (mã đầu hỏng → rỗng). */
export function parseRequestIds(raw: unknown): string[] {
  if (typeof raw !== "string") return [];
  const ids = raw.split(SEPARATOR, MAX_REQUEST_IDS);
  const bad = ids.findIndex((id) => !requestIdSchema.safeParse(id).success);
  return bad === -1 ? ids : ids.slice(0, bad);
}

export function serializeRequestIds(ids: readonly string[]): string {
  return ids.slice(0, MAX_REQUEST_IDS).join(SEPARATOR);
}
