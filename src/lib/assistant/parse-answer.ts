/**
 * Hiển thị câu trả lời của Trợ lý AN TOÀN, KHÔNG thư viện markdown, KHÔNG `dangerouslySetInnerHTML` (lớp 2 — máy chủ đã
 * lọc ở `backend/app/assistant/sanitize.py`; CSP `img-src/connect-src 'self'` là lớp 3).
 *
 * Chỉ hiểu: đoạn, danh sách (`- ` · `• ` · `* ` · `1. `), `**đậm**`, liên kết `[chữ](/đường-dẫn)` CHỈ khi đường dẫn khớp
 * allowlist nội bộ. Ảnh markdown bị bỏ, thẻ HTML bị bỏ, liên kết ngoài còn lại chữ, URL trần / email / chuỗi giống số
 * điện thoại → "[đã ẩn]" — áp dụng CẢ lúc chữ đang chảy (parse lại toàn bộ bộ đệm mỗi lần có chữ mới).
 * Mọi thứ còn lại là CHỮ (React tự escape).
 */

/** ⚠ Trùng từng ký tự `INTERNAL_LINK_SOURCE` ở `backend/app/assistant/sanitize.py` (vitest đối chiếu). */
export const INTERNAL_LINK_SOURCE =
  "^/(sinh-vien(/[a-z0-9-]+)*|thong-bao(/bai)?(/[a-z0-9-]+)?|chuong-trinh-dao-tao(/[a-z0-9-]+)?|huong-dan|quyen-rieng-tu|dieu-khoan|quen-mat-khau)(#[a-z0-9-]+)?$";
export const INTERNAL_LINK = new RegExp(INTERNAL_LINK_SOURCE);
export const HIDDEN = "[đã ẩn]";

export type Inline = { type: "text"; text: string } | { type: "strong"; text: string } | { type: "link"; text: string; href: string };
export type Block = { type: "p"; inlines: Inline[] } | { type: "ul"; items: Inline[][] } | { type: "ol"; items: Inline[][] };

const SCRIPT = /<(script|style|iframe|object)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
const IMAGE = /!\[[^\]]*\]\([^)]*\)/g;
// Liên kết/ảnh KIỂU THAM CHIẾU (`[chữ][1]` + dòng `[1]: url`)
const REF_DEF = /^[ \t]*\[[^\]]+\]:.*$/gm;
const REF_LINK = /!?\[([^\]]*)\]\[[^\]]*\]/g;
const TAG = /<\/?[a-zA-Z][^>]*>|<!--[\s\S]*?-->/g;
const URL_RE = /(?:(?:https?|ftp):)?\/\/[^\s)\]]+|www\.[^\s)\]]+|(?:javascript|data|vbscript):[^\s)\]]*/gi;
// Chữ có dấu như máy chủ (`\w` của Python là Unicode): "nguyễn@trường.vn" ẩn trọn (review)
const EMAIL = /[\p{L}\p{N}_.+-]+@[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)+/gu;
// Cùng luật với máy chủ (`DIGIT_RUN` của masking.py): nhóm ≥ 2 chữ số (có thể trong ngoặc) nối bằng 1 dấu cách/chấm/gạch,
// tổng ≥ 9 chữ số; số tiền có đơn vị theo sau giữ nguyên
const DIGITS = /(?<!\d)(?:\(\d{2,4}\)|\d{2,})(?:[ .-]\d{2,})*(?!\d)/g;
const MONEY_AFTER = /^\s*(?:đ\b|đồng|vnđ|vnd|₫)/i;
const SURROGATE = /[\ud800-\udfff]/g;
const LINK = /\[([^\]]*)\]\(([^)\s]*)\)/g;
const BOLD = /\*\*([^*\n]+?)\*\*/g;
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** Giải mã thực thể HTML TRƯỚC khi lọc (`&#106;avascript:`, `&#x2F;&#x2F;evil`) — như máy chủ (`html.unescape`). */
function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, body: string) => {
    if (body[0] === "#") {
      const code = body[1].toLowerCase() === "x" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[body.toLowerCase()] ?? m;
  });
}

function hideSensitive(text: string): string {
  return text
    .replace(EMAIL, HIDDEN)
    .replace(DIGITS, (m: string, offset: number, whole: string) =>
      (m.match(/\d/g)?.length ?? 0) >= 9 && !MONEY_AFTER.test(whole.slice(offset + m.length)) ? HIDDEN : m,
    );
}

/** Chữ thường (không liên kết): ẩn URL trần, email, SĐT; tách `**đậm**`. */
function plainInlines(text: string): Inline[] {
  const cleaned = hideSensitive(text.replace(URL_RE, HIDDEN));
  const out: Inline[] = [];
  let last = 0;
  for (const m of cleaned.matchAll(BOLD)) {
    if (m.index > last) out.push({ type: "text", text: cleaned.slice(last, m.index) });
    out.push({ type: "strong", text: m[1] });
    last = m.index + m[0].length;
  }
  if (last < cleaned.length) out.push({ type: "text", text: cleaned.slice(last) });
  return out;
}

function lineInlines(line: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  for (const m of line.matchAll(LINK)) {
    out.push(...plainInlines(line.slice(last, m.index)));
    const [, label, href] = m;
    // Nhãn của liên kết NỘI BỘ cũng có thể chứa URL ngoài ("[https://evil…](/sinh-vien)") → ẩn như chữ thường (review)
    if (INTERNAL_LINK.test(href)) out.push({ type: "link", text: hideSensitive(label.replace(URL_RE, HIDDEN)), href });
    else out.push(...plainInlines(label));
    last = m.index + m[0].length;
  }
  out.push(...plainInlines(line.slice(last)));
  // gộp các mảnh chữ liền nhau
  return out.reduce<Inline[]>((acc, i) => {
    const prev = acc.at(-1);
    if (prev && prev.type === "text" && i.type === "text") prev.text += i.text;
    else if (i.text) acc.push({ ...i });
    return acc;
  }, []);
}

const UL = /^\s*[-•*]\s+/;
const OL = /^\s*\d+[.)]\s+/;

export function parseAnswer(raw: string): Block[] {
  const text = decodeEntities(raw)
    .replace(SURROGATE, "")
    .replace(SCRIPT, "")
    .replace(IMAGE, "")
    .replace(REF_DEF, "")
    .replace(REF_LINK, (m: string, label: string) => (m.startsWith("!") ? "" : label))
    .replace(TAG, "")
    .replace(/\r\n/g, "\n");
  const blocks: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) {
      const inlines = lineInlines(para.join(" ").trim());
      if (inlines.length) blocks.push({ type: "p", inlines });
    }
    para = [];
  };
  for (const line of text.split("\n")) {
    const kind = UL.test(line) ? "ul" : OL.test(line) ? "ol" : null;
    if (kind) {
      flush();
      const item = lineInlines(line.replace(kind === "ul" ? UL : OL, ""));
      const prev = blocks.at(-1);
      if (prev && prev.type === kind) prev.items.push(item);
      else blocks.push({ type: kind, items: [item] });
    } else if (!line.trim()) {
      flush();
    } else {
      para.push(line.trim());
    }
  }
  flush();
  return blocks;
}
