/**
 * Làm sạch HTML nội dung bài viết theo nguyên tắc ALLOWLIST (chỉ giữ cái được phép),
 * an toàn hơn blocklist vì thẻ/thuộc tính lạ mặc định bị loại.
 * - Thẻ nguy hiểm (script, iframe, form…) → xóa cả nội dung.
 * - Thẻ không có trong allowlist (span, font, div…) → "bóc" thẻ, giữ nội dung chữ.
 * - Thuộc tính: chỉ giữ href/src/alt/colspan/rowspan; bỏ toàn bộ style, class, on*.
 * - Link chỉ chấp nhận http(s)/mailto → chặn `javascript:`.
 */
import * as cheerio from "cheerio";

const DROP_WITH_CONTENT = new Set([
  "script", "style", "iframe", "object", "embed", "form", "input", "button",
  "select", "textarea", "noscript", "link", "meta", "svg", "canvas", "video", "audio",
]);

const ALLOWED_TAGS = new Set([
  "p", "br", "strong", "b", "em", "i", "u", "ul", "ol", "li", "a", "img",
  "table", "thead", "tbody", "tr", "th", "td", "h2", "h3", "h4", "blockquote", "hr",
]);

const ALLOWED_ATTRS: Record<string, string[]> = {
  a: ["href"],
  img: ["src", "alt"],
  td: ["colspan", "rowspan"],
  th: ["colspan", "rowspan"],
};

/** Chuyển URL tương đối thành tuyệt đối; trả null nếu giao thức không an toàn. */
export function safeUrl(raw: string | undefined, base: string, protocols = ["http:", "https:"]) {
  if (!raw) return null;
  try {
    const url = new URL(raw.trim(), base);
    return protocols.includes(url.protocol) ? url.toString() : null;
  } catch {
    return null;
  }
}

const RASTER_DATA_URI = /^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i;

export function isRasterDataUri(value: string): boolean {
  return RASTER_DATA_URI.test(value);
}

export function sanitizeHtml(html: string, baseUrl: string): string {
  const $ = cheerio.load(`<div id="__root">${html}</div>`, null, false);
  const root = $("#__root");

  // Comment HTML
  root.find("*").addBack().contents().filter((_, node) => node.type === "comment").remove();

  // LƯU Ý: domhandler gán type "script"/"style" (không phải "tag") cho <script>/<style>
  // → phải lọc theo tên thẻ, KHÔNG lọc theo el.type (lỗi này từng làm lọt <script> — xem test).
  root.find("*").each((_, el) => {
    if ("tagName" in el && DROP_WITH_CONTENT.has(el.tagName.toLowerCase())) $(el).remove();
  });

  // Duyệt từ trong ra ngoài (reverse) để bóc thẻ lồng nhau an toàn
  const elements = root.find("*").toArray().reverse();
  for (const el of elements) {
    if (!("tagName" in el)) continue;
    const tag = el.tagName.toLowerCase();
    const $el = $(el);

    if (!ALLOWED_TAGS.has(tag)) {
      // div/h1/h5… mang tính khối → đổi thành <p> để giữ xuống dòng; còn lại bóc thẻ
      if (["div", "h1", "h5", "h6", "section", "article"].includes(tag)) {
        el.tagName = "p";
      } else {
        $el.replaceWith($el.contents());
        continue;
      }
    }

    const keep = ALLOWED_ATTRS[el.tagName] ?? [];
    for (const name of Object.keys(el.attribs)) {
      if (!keep.includes(name)) $el.removeAttr(name);
    }

    if (el.tagName === "a") {
      const href = safeUrl($el.attr("href"), baseUrl, ["http:", "https:", "mailto:"]);
      if (href) {
        $el.attr("href", href);
        $el.attr("target", "_blank");
        $el.attr("rel", "noopener noreferrer nofollow");
      } else {
        $el.replaceWith($el.contents());
      }
    }

    if (el.tagName === "img") {
      const raw = $el.attr("src") ?? "";
      // Ảnh nhúng base64 dạng raster được giữ lại (script crawl sẽ tách ra file riêng).
      // KHÔNG chấp nhận data:image/svg+xml vì SVG có thể chứa script.
      const src = isRasterDataUri(raw) ? raw : safeUrl(raw, baseUrl);
      if (src) $el.attr("src", src);
      else $el.remove();
    }
  }

  // <p> bị lồng trong <p> (do đổi div → p) → bóc lớp ngoài
  root.find("p").each((_, el) => {
    const $el = $(el);
    if ($el.children("p").length > 0) $el.replaceWith($el.contents());
  });

  // Đoạn rỗng (chỉ có &nbsp;/khoảng trắng, không có ảnh)
  root.find("p, li, h2, h3, h4").each((_, el) => {
    const $el = $(el);
    if ($el.find("img").length === 0 && $el.text().replace(/ /g, " ").trim() === "") {
      $el.remove();
    }
  });

  return (root.html() ?? "").replace(/\s{2,}/g, " ").trim();
}

/** Lấy văn bản thuần (để làm đoạn trích / tìm kiếm). */
export function htmlToText(html: string): string {
  const $ = cheerio.load(`<div>${html}</div>`, null, false);
  $("br").replaceWith(" ");
  $("p, li, tr, h2, h3, h4").append(" ");
  return $.root().text().replace(/ /g, " ").replace(/\s+/g, " ").trim();
}
