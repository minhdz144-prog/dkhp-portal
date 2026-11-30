/**
 * Ngày giờ theo GIỜ VIỆT NAM (UTC+7, không có giờ mùa hè) — dùng chung client/server.
 *
 * ⚠ Máy chủ (Vercel) chạy giờ UTC. Ô `<input type="date|datetime-local">` không có múi giờ →
 * PHẢI hiểu chuỗi người dùng nhập là giờ Việt Nam, nếu không "mở đợt lúc 08:00" sẽ thành 15:00.
 */

const VN_OFFSET = "+07:00";
const VN_TZ = "Asia/Ho_Chi_Minh";

/** "2026-11-16" → Date lúc 00:00:00 giờ VN (hoặc 23:59:59.999 nếu `endOfDay`). */
export function parseDateVN(value: string, endOfDay = false): Date {
  return new Date(`${value}T${endOfDay ? "23:59:59.999" : "00:00:00"}${VN_OFFSET}`);
}

/** "2026-11-16T08:00" → Date tương ứng 08:00 giờ VN. */
export function parseDateTimeVN(value: string): Date {
  return new Date(`${value}:00${VN_OFFSET}`);
}

/** Các thành phần ngày giờ theo giờ VN. */
function partsVN(date: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: VN_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  return { y: get("year"), m: get("month"), d: get("day"), h: get("hour") === "24" ? "00" : get("hour"), min: get("minute") };
}

/** Date → "2026-11-16" (giá trị cho `<input type="date">`). */
export function toDateInputVN(date: Date): string {
  const p = partsVN(date);
  return `${p.y}-${p.m}-${p.d}`;
}

/** Date → "2026-11-16T08:00" (giá trị cho `<input type="datetime-local">`). */
export function toDateTimeInputVN(date: Date): string {
  const p = partsVN(date);
  return `${p.y}-${p.m}-${p.d}T${p.h}:${p.min}`;
}

/** Hiển thị "16/11/2026". */
export function formatDateVN(date: Date): string {
  const p = partsVN(date);
  return `${p.d}/${p.m}/${p.y}`;
}

/** Hiển thị "08:00 16/11/2026". */
export function formatDateTimeVN(date: Date): string {
  const p = partsVN(date);
  return `${p.h}:${p.min} ${p.d}/${p.m}/${p.y}`;
}

export const DATE_INPUT_RE = /^\d{4}-\d{2}-\d{2}$/;
export const DATETIME_INPUT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

/** "YYYY-MM-DD" là ngày CÓ THẬT (30/02, tháng 13 → false) — như `date.fromisoformat` của backend (năm ≥ 1). */
export function isRealDateInput(value: string): boolean {
  if (!DATE_INPUT_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number) as [number, number, number];
  if (y < 1 || m < 1 || m > 12 || d < 1) return false;
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1] as number;
  return d <= days;
}

const WEEKDAYS_VN = ["Chủ nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"] as const;

/** Dòng ngày kiểu đầu báo: "Thứ Ba, 10/11/2026" — thứ tính theo NGÀY VIỆT NAM (không theo múi giờ máy chủ). */
export function formatLongDateVN(date: Date): string {
  const p = partsVN(date);
  const weekday = new Date(Date.UTC(Number(p.y), Number(p.m) - 1, Number(p.d))).getUTCDay();
  return `${WEEKDAYS_VN[weekday]}, ${p.d}/${p.m}/${p.y}`;
}
