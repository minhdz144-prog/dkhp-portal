/**
 * Nội dung tin do Phòng Đào tạo soạn: nhập VĂN BẢN THƯỜNG → chuyển thành HTML an toàn.
 * An toàn theo cách xây dựng: escape TOÀN BỘ ký tự HTML trước, sau đó mới thêm thẻ do chính hàm này tạo
 * (<p>, <br>, <a> cho URL http/https) → người soạn không thể chèn <script>/thuộc tính on* (chống XSS).
 * Quy ước: dòng trống = đoạn mới; xuống dòng = <br>; dòng bắt đầu "- " = danh sách.
 */

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ESCAPES[c]);

/** Tự tạo liên kết cho URL http(s) — chạy SAU escape nên URL không thể phá vỡ thuộc tính. */
function linkify(escaped: string): string {
  return escaped.replace(/\bhttps?:\/\/[^\s<]+[^\s<.,;:!?)]/g, (url) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>`);
}

export function plainTextToHtml(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .trim()
    .split(/\n{2,}/)
    .map((block) => {
      const lines = block.split("\n");
      if (lines.every((l) => /^\s*[-•]\s+/.test(l))) {
        return `<ul>${lines.map((l) => `<li>${linkify(escapeHtml(l.replace(/^\s*[-•]\s+/, "")))}</li>`).join("")}</ul>`;
      }
      return `<p>${lines.map((l) => linkify(escapeHtml(l))).join("<br>")}</p>`;
    })
    .filter((b) => b !== "<p></p>")
    .join("\n");
}

/** Ngược lại (để sửa tin do hệ thống tạo): bỏ thẻ, khôi phục xuống dòng. Chỉ dùng cho HTML do `plainTextToHtml` sinh ra. */
export function htmlToPlainText(html: string): string {
  return html
    .replace(/<\/p>\s*<p>|<\/p>\s*\n\s*<(p|ul)>/g, "\n\n")
    .replace(/<\/ul>\s*\n?\s*<p>/g, "\n\n")
    .replace(/<li>/g, "- ")
    .replace(/<\/li>/g, "\n")
    .replace(/<br\s*\/?>/g, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
