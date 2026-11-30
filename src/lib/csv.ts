/**
 * XUẤT CSV (T4.06) — hàm THUẦN (dễ unit test).
 * - RFC 4180: phân tách bằng dấu phẩy, dòng kết thúc CRLF, ô có `, " CR LF` hoặc khoảng trắng đầu/cuối được bọc "…",
 *   dấu " bên trong nhân đôi.
 * - BOM UTF-8 ở đầu tệp → Excel nhận đúng tiếng Việt có dấu (thiếu BOM, Excel đọc theo bảng mã ANSI → lỗi font).
 * - CHỐNG CSV/FORMULA INJECTION (OWASP): ô CHUỖI bắt đầu bằng = + - @ TAB CR có thể bị Excel/Sheets chạy như công thức
 *   (vd. tên SV "=HYPERLINK(...)") → thêm dấu ' phía trước để luôn hiển thị là chữ. Ô SỐ giữ nguyên.
 */

export type CsvCell = string | number | null | undefined;

const FORMULA_START = /^[=+\-@\t\r]/;

/** Vô hiệu hóa công thức trong ô chuỗi (chỉ áp dụng cho chuỗi, không áp dụng cho số). */
export function neutralizeFormula(value: string): string {
  return FORMULA_START.test(value) ? `'${value}` : value;
}

export function csvCell(value: CsvCell): string {
  if (value === null || value === undefined) return "";
  const text = typeof value === "number" ? (Number.isFinite(value) ? String(value) : "") : neutralizeFormula(value);
  return /[",\r\n]|^\s|\s$/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Bảng → nội dung tệp CSV (có BOM UTF-8). */
export function toCsv(rows: CsvCell[][]): string {
  return "﻿" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

/** Tên tệp an toàn cho header Content-Disposition (bỏ ký tự đặc biệt). */
export function safeFileName(name: string): string {
  return name.replace(/[^\w.-]+/g, "-").replace(/-+/g, "-");
}

/** Response tải tệp CSV (dùng chung cho route của GV và PĐT). Không cache: dữ liệu cá nhân. */
export function csvFileResponse(content: string, fileName: string): Response {
  return new Response(content, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${safeFileName(fileName)}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
