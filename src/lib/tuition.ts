/**
 * HỌC PHÍ (Gđ 14) — hàm thuần dùng chung cho trang đăng ký (học phí tạm tính), form học kỳ, phiếu báo.
 *
 * Tiền luôn là số NGUYÊN VNĐ. Định dạng `1.250.000 đ` bằng `Intl.NumberFormat("vi-VN")` + " đ" — KHÔNG dùng kiểu
 * `currency` (ký hiệu ₫ và khoảng trắng hẹp khác nhau giữa Node và Edge → bản máy chủ và trình duyệt lệch nhau).
 * Số tiền ở đây CHỈ để hiển thị — số tiền thanh toán luôn tính lại ở máy chủ.
 */

const NUMBER_VN = new Intl.NumberFormat("vi-VN");

/** Trần đơn giá 1 tín chỉ (≡ `MAX_TUITION_PER_CREDIT` của backend): 60 TC × 10 triệu < trần 1 tỷ/giao dịch của VNPay. */
export const MAX_TUITION_PER_CREDIT = 10_000_000;

export const VND_INPUT_ERROR = "Chỉ nhập số (vd. 1.250.000).";

/** "1.250.000" — dùng cho ô nhập của form. */
export function formatVndPlain(amount: number): string {
  return NUMBER_VN.format(amount);
}

/** "1.250.000 đ". */
export function formatVnd(amount: number): string {
  return `${NUMBER_VN.format(amount)} đ`;
}

/** Học phí tạm tính = tín chỉ × đơn giá (số nguyên; vượt phạm vi an toàn của JS → lỗi thay vì số sai). */
export function estimateTuition(credits: number, pricePerCredit: number): number {
  const total = credits * pricePerCredit;
  if (!Number.isSafeInteger(total)) throw new RangeError("Học phí vượt phạm vi tính được.");
  return total;
}

export type ParsedVnd = { ok: true; value: number | null } | { ok: false; error: string };

/**
 * Ô chữ số tiền (`type="text" inputMode="numeric"` — KHÔNG `type="number"`: Edge báo `value === ""` khi gõ "1.250.000"
 * → thành rỗng → xóa giá). Nhận: toàn chữ số ("1250000") HOẶC nhóm hàng nghìn ĐÚNG CHUẨN bằng dấu chấm / khoảng trắng
 * ("1.250.000", "1 250 000"). "1.5" / "1.25" / "12.50.000" → LỖI (review 29/11: bỏ mọi dấu chấm sẽ âm thầm thành 15 đ khi PĐT
 * định gõ 1,5 triệu). Rỗng → `null` (chưa công bố). Dấu phẩy, chữ, dấu âm, số mũ → lỗi.
 */
export function parseVndInput(raw: string): ParsedVnd {
  const s = raw.trim();
  if (s === "") return { ok: true, value: null };
  if (!/^(?:[0-9]+|[0-9]{1,3}(?:[.\s][0-9]{3})+)$/.test(s)) return { ok: false, error: VND_INPUT_ERROR };
  return { ok: true, value: Number(s.replace(/[.\s]/g, "")) };
}

/* ---------------------------------------------------------------- T14.02 — công nợ (chỉ đọc) */

export type TuitionStatus = "owing" | "settled" | "credit";

const STATUS_LABEL: Record<TuitionStatus, string> = { owing: "Còn nợ", settled: "Đã đủ", credit: "Thừa (chờ hoàn)" };

export function tuitionStatusLabel(status: TuitionStatus): string {
  return STATUS_LABEL[status];
}

/** Số ngày lịch VN giữa 2 thời điểm (theo NGÀY giờ Việt Nam, không theo 24 giờ). */
function vnDayNumber(iso: string): number {
  return Math.floor((Date.parse(iso) + 7 * 3_600_000) / 86_400_000);
}

function vnDate(iso: string): string {
  const d = new Date(Date.parse(iso) + 7 * 3_600_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
}

/**
 * Dòng hạn nộp của phiếu báo, tính theo giờ MÁY CHỦ (`serverNow`) để không lệch đồng hồ máy SV. Không còn gì phải nộp
 * (`balance ≤ 0`) hoặc chưa có hạn → null.
 */
export function tuitionDueText(
  dueAt: string | undefined,
  serverNow: string,
  balance: number,
): { tone: "normal" | "warn" | "danger"; text: string } | null {
  if (!dueAt || balance <= 0) return null;
  const date = vnDate(dueAt);
  if (Date.parse(serverNow) > Date.parse(dueAt)) return { tone: "danger", text: `Quá hạn (hạn ${date})` };
  const days = vnDayNumber(dueAt) - vnDayNumber(serverNow);
  if (days <= 0) return { tone: "warn", text: `Hạn cuối hôm nay (${date})` };
  return { tone: "normal", text: `Còn ${days} ngày (hạn ${date})` };
}

export type TuitionAccountRow = {
  studentCode: string;
  fullName: string;
  cohort: number | null;
  majorCode: string;
  credits: number;
  due: number;
  paid: number;
  refunded: number;
  balance: number;
  status: TuitionStatus;
};

/** Bảng công nợ → hàng CSV (số tiền để SỐ THÔ — Excel cộng được; chống công thức do `toCsv` lo). Bị cắt (> 5.000 SV) →
 *  thêm 1 dòng cảnh báo cuối tệp thay vì im lặng (review 29/11, L6). */
export function tuitionCsvRows(rows: TuitionAccountRow[], truncated = false): (string | number | null)[][] {
  return [
    ["Mã SV", "Họ tên", "Khóa", "Mã ngành", "Tín chỉ", "Phải thu (đ)", "Đã thu (đ)", "Đã hoàn (đ)", "Còn phải nộp (đ)", "Trạng thái"],
    ...rows.map((r) => [r.studentCode, r.fullName, r.cohort, r.majorCode, r.credits, r.due, r.paid, r.refunded, r.balance, tuitionStatusLabel(r.status)]),
    ...(truncated ? [[`(Tệp chỉ có ${rows.length} sinh viên đầu tiên theo số dư — danh sách đầy đủ dài hơn giới hạn xuất.)`]] : []),
  ];
}

/** Nhãn trạng thái 1 lệnh thanh toán (lịch sử giao dịch). */
export const PAYMENT_STATUS_LABEL = {
  pending: "Đang chờ",
  paid: "Đã thanh toán",
  failed: "Không thành công",
  expired: "Hết hạn",
  review: "Cần đối soát",
} as const;
