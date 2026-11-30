/**
 * Các hàm PHÂN TÍCH HTML của cổng Phòng Quản lý Đào tạo NTTU.
 * Hàm thuần: nhận HTML + URL gốc, trả dữ liệu có cấu trúc, không gọi mạng → unit test được
 * (tests/unit/crawl-parse.test.ts). Khi trang gốc đổi giao diện, chỉ cần sửa file này.
 */
import * as cheerio from "cheerio";
import type { CheerioAPI } from "cheerio";
import { slugify } from "../../src/lib/slug";
import type {
  NttAttachment,
  NttCampus,
  NttFaculty,
  NttMajor,
  NttMenuItem,
  NttProgram,
  NttSite,
} from "../../src/types/ntt-data";
import { htmlToText, safeUrl, sanitizeHtml } from "./sanitize";

type Node = Parameters<CheerioAPI>[0];

/**
 * Nạp HTML và gỡ <style>/<script>/<noscript> ngay từ đầu: trang gốc có bảng dán từ Excel,
 * MỖI ô <td> chứa một khối <style> → nếu không gỡ, `.text()` sẽ đọc lẫn mã CSS.
 */
function loadDocument(html: string): CheerioAPI {
  const $ = cheerio.load(html);
  $("style, script, noscript").remove();
  return $;
}

/** Gộp khoảng trắng (kể cả &nbsp;) thành 1 dấu cách. */
export function clean(text: string | undefined | null): string {
  return (text ?? "").replace(/ /g, " ").replace(/\s+/g, " ").trim();
}

/** Tách nội dung 1 phần tử thành các dòng theo thẻ <br>. */
function lines($: CheerioAPI, el: Node): string[] {
  const html = $(el).html() ?? "";
  return html
    .split(/<br\s*\/?>/i)
    .map((part) => clean(cheerio.load(part, null, false).root().text()))
    .filter(Boolean);
}

// ───────────────────────────── Ngày tháng ─────────────────────────────

/** "04/11/2026" → "2026-11-04T00:00:00+07:00" (múi giờ Việt Nam). null nếu không hợp lệ. */
export function toIsoDate(text: string | undefined): string | null {
  const m = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(text ?? "");
  if (!m) return null;
  const [, d, mo, y] = m;
  const day = Number(d);
  const month = Number(mo);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${y}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}T00:00:00+07:00`;
}

/** "[THÔNG BÁO] Về việc…" → { tag: "THÔNG BÁO", title: "Về việc…" } */
export function splitTitleTag(raw: string): { tag: string | null; title: string } {
  const text = clean(raw);
  const m = /^\[([^\]]{2,30})\]\s*/.exec(text);
  if (!m) return { tag: null, title: text };
  const rest = text.slice(m[0].length);
  return {
    tag: m[1].trim().toUpperCase(),
    title: rest.charAt(0).toUpperCase() + rest.slice(1),
  };
}

/** Giải mã email bị Cloudflare che (`/cdn-cgi/l/email-protection#<hex>`). */
export function decodeCfEmail(hex: string): string | null {
  if (!/^[0-9a-f]{4,}$/i.test(hex) || hex.length % 2 !== 0) return null;
  const key = parseInt(hex.slice(0, 2), 16);
  let out = "";
  for (let i = 2; i < hex.length; i += 2) {
    out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ key);
  }
  return out.includes("@") ? out : null;
}

// ───────────────────────────── Trang chủ: menu, footer ─────────────────────────────

export function parseMenu(html: string, baseUrl: string): NttMenuItem[] {
  const $ = loadDocument(html);
  const walk = (li: Node): NttMenuItem => {
    const a = $(li).children("a").first();
    const href = a.attr("href");
    return {
      label: clean(a.text()),
      url: href && href !== "#" ? safeUrl(href, baseUrl) : null,
      children: $(li)
        .children("ul")
        .children("li")
        .toArray()
        .map(walk)
        .filter((item) => item.label),
    };
  };
  return $("ul.menu_news").first().children("li").toArray().map(walk).filter((i) => i.label);
}

export function parseFooter(html: string): Pick<NttSite, "contact" | "campuses"> {
  const $ = loadDocument(html);
  const footer = $("footer").first();

  const unitP = footer.find("i.fa-home").first().next("p");
  const phoneLines = lines($, footer.find("i.fa-phone").first().next("p").get(0) ?? []);
  const hotlineMatch = /hotline:?\s*(.+)/i.exec(phoneLines[0] ?? "");

  let email: string | null = null;
  const cf = footer.find("a[href*='email-protection#']").first().attr("href");
  if (cf) email = decodeCfEmail(cf.split("#")[1] ?? "");
  if (!email) {
    const mailto = footer.find("a[href^='mailto:']").first().attr("href");
    if (mailto) email = mailto.replace(/^mailto:/, "");
  }

  const campuses: NttCampus[] = footer
    .find("i.fa-map-marker")
    .toArray()
    .map((icon) => {
      const p = $(icon).next("p");
      const name = clean(p.find("strong").first().text());
      const address = lines($, p.get(0) ?? [])
        .filter((line) => line !== name)
        .join(" ")
        .replace(/,\s*$/, "");
      return { name, address };
    })
    .filter((c) => c.name && c.address);

  return {
    contact: {
      unit: unitP.length ? lines($, unitP.get(0) ?? []) : [],
      hotline: hotlineMatch ? clean(hotlineMatch[1]) : null,
      hotlineNotes: phoneLines.slice(1),
      email,
      facebook: footer.find("a[href*='facebook.com/']").first().attr("href") ?? null,
    },
    campuses,
  };
}

/** Lấy danh sách đơn vị từ menu "Khoa/ Viện" → nhóm "Khoa" | "Viện" | "Trung tâm". */
export function facultiesFromMenu(menu: NttMenuItem[]): NttFaculty[] {
  const root = menu.find((item) => /khoa\s*\/\s*vi[eệ]n/i.test(item.label));
  if (!root) return [];
  const result: NttFaculty[] = [];
  for (const group of root.children) {
    const type: NttFaculty["type"] = /trung\s*t[aâ]m/i.test(group.label)
      ? "trung-tam"
      : /vi[eệ]n/i.test(group.label)
        ? "vien"
        : "khoa";
    const leaves = group.children.length ? group.children : [group];
    for (const leaf of leaves) {
      if (!leaf.label) continue;
      result.push({ slug: slugify(leaf.label), name: leaf.label, type, website: leaf.url });
    }
  }
  return result;
}

export function detectCaptcha(html: string): boolean {
  return /GetCaptcha|captcha/i.test(html);
}

// ───────────────────────────── Danh sách tin theo chuyên mục ─────────────────────────────

export type ListItem = { title: string; url: string; publishedAt: string | null };

export function parseCategoryList(
  html: string,
  baseUrl: string,
): { items: ListItem[]; total: number | null } {
  const $ = loadDocument(html);
  const items: ListItem[] = [];
  const seen = new Set<string>();

  // Khối tin chính — bỏ qua cột phụ "Tin liên quan" (.aside_news)
  $(".block_news")
    .filter((_, el) => $(el).closest(".aside_news").length === 0)
    .find(".item")
    .each((_, item) => {
      const a = $(item).find(".text_content a[href*='/tin-tuc/']").first();
      const url = safeUrl(a.attr("href"), baseUrl);
      if (!url || seen.has(url)) return;
      seen.add(url);
      items.push({
        title: clean(a.attr("title") || a.text()),
        url,
        publishedAt: toIsoDate($(item).find(".date").first().text()),
      });
    });

  const summary = clean($(".pagination-span-summary").first().text());
  const totalMatch = /trên\s+([\d.,]+)\s+dòng/i.exec(summary);
  const total = totalMatch ? Number(totalMatch[1].replace(/[.,]/g, "")) : null;

  return { items, total };
}

// ───────────────────────────── Chi tiết bài viết ─────────────────────────────

export type ParsedArticle = {
  rawTitle: string;
  publishedAt: string | null;
  views: number | null;
  contentHtml: string;
  text: string;
  images: string[];
  attachments: NttAttachment[];
};

const DOC_EXT = /\.(pdf|docx?|xlsx?|pptx?|zip|rar)(?:$|[?#])/i;

export function parseArticle(html: string, url: string): ParsedArticle | null {
  const $ = loadDocument(html);
  const detail = $(".news_detail").first();
  if (!detail.length) return null;

  const rawTitle = clean(detail.find("h1.title").first().text());
  const meta = clean(detail.find(".date").first().text());
  const viewsMatch = /lượt xem:\s*([\d.,]+)/i.exec(meta);
  const content = detail.find(".content").first();

  // 1) Gom file đính kèm (PDF/Word…) — kể cả link xem trực tuyến "ViewFileOnline?filePath=…"
  // Cùng 1 file thường có 2 link ("Tải về" + "Xem trực tuyến"); tên đẹp nhất nằm ở tham số fileName.
  const files = new Map<string, { name: string; fromParam: boolean }>();
  content.find("a[href]").each((_, a) => {
    const href = $(a).attr("href") ?? "";
    let fileUrl: string | null = null;
    let name = clean($(a).text());
    let fromParam = false;
    if (/ViewFileOnline/i.test(href)) {
      const params = new URL(href, url).searchParams;
      fileUrl = safeUrl(params.get("filePath") ?? undefined, url);
      const paramName = clean(params.get("fileName") ?? "");
      if (paramName) [name, fromParam] = [paramName, true];
    } else if (DOC_EXT.test(href)) {
      fileUrl = safeUrl(href, url);
    }
    if (!fileUrl) return;
    if (!name || /^(tải về|xem|xem tại đây|tại đây)$/i.test(name)) {
      name = decodeURIComponent(fileUrl.split("/").pop() ?? "Tệp đính kèm");
    }
    const existing = files.get(fileUrl);
    if (!existing || (fromParam && !existing.fromParam)) files.set(fileUrl, { name, fromParam });
  });
  const attachments: NttAttachment[] = [...files].map(([fileUrl, f]) => ({ name: f.name, url: fileUrl }));

  // Một số bài đăng ảnh bằng <input type="image"> thay vì <img> → chuẩn hóa thành <img>
  content.find("input[type='image'][src]").each((_, el) => {
    $(el).replaceWith($("<img>").attr("src", $(el).attr("src") ?? "").attr("alt", ""));
  });

  // 2) Xóa khối "Tập tin đính kèm" khỏi nội dung (đã chuyển thành danh sách attachments)
  const marker = content
    .find("*")
    .filter((_, el) => /^tập tin đính kèm$/i.test(clean($(el).text())))
    .last();
  if (marker.length) {
    const block = marker.parentsUntil(content).last();
    const anchor = (block.length ? block : marker).get(0);
    // Xóa mọi nút phía sau (kể cả nút văn bản như "-----", nextAll() chỉ lấy phần tử)
    let next = anchor?.nextSibling ?? null;
    while (next) {
      const after: typeof next | null = next.nextSibling;
      $(next).remove();
      next = after;
    }
    if (anchor) $(anchor).remove();
  }
  content.find("a[href*='ViewFileOnline']").remove();

  const contentHtml = sanitizeHtml(content.html() ?? "", url);
  const images = cheerio
    .load(contentHtml, null, false)("img")
    .toArray()
    .map((img) => img.attribs.src)
    .filter((src): src is string => Boolean(src));

  return {
    rawTitle,
    publishedAt: toIsoDate(meta),
    views: viewsMatch ? Number(viewsMatch[1].replace(/[.,]/g, "")) : null,
    contentHtml,
    text: htmlToText(contentHtml),
    images,
    attachments,
  };
}

/** Đoạn trích ≤ max ký tự, cắt ở ranh giới từ. */
export function makeExcerpt(text: string, max = 200): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 20)).trim()}…`;
}

// ───────────────────────────── Bảng ngành & CTĐT ─────────────────────────────

function cellTexts($: CheerioAPI, tr: Node): string[] {
  return $(tr)
    .children("td")
    .toArray()
    .map((td) => clean($(td).text()));
}

/** Bảng "Danh mục ngành đào tạo": STT | Mã ngành | Tên (VN) | Tên (EN) */
export function parseMajorsTable(html: string): NttMajor[] {
  const $ = loadDocument(html);
  const result = new Map<string, NttMajor>();
  $(".news_detail .content table tr").each((_, tr) => {
    const cells = cellTexts($, tr);
    const codeIndex = cells.findIndex((c) => /^\d{7}$/.test(c));
    if (codeIndex < 0 || cells.length < codeIndex + 3) return;
    const code = cells[codeIndex];
    if (!result.has(code)) {
      result.set(code, { code, name: cells[codeIndex + 1], nameEn: cells[codeIndex + 2] });
    }
  });
  return [...result.values()];
}

function splitSpecializations(text: string): string[] {
  return text
    .split(/;|\n|(?=\s-\s)|^-\s/)
    .map((s) => clean(s).replace(/^[-–•]\s*/, "").replace(/[.;]$/, ""))
    .filter((s) => s && s !== "-");
}

/**
 * Bảng "Ngành đào tạo trình độ đại học - khóa N":
 * STT | Mã ngành | Tên ngành | Chuyên ngành | Tên tiếng Anh | Quyết định | CTĐT | Bản mô tả
 * Một số dòng gộp ô (rowspan) mã + tên ngành với dòng trên → chỉ còn 6 ô, kế thừa từ dòng trước.
 */
export function parseProgramsTable(html: string, baseUrl: string): NttProgram[] {
  const $ = loadDocument(html);
  const programs: NttProgram[] = [];
  let prev: NttProgram | null = null;

  $(".news_detail .content table tr").each((_, tr) => {
    const tds = $(tr).children("td").toArray();
    if (tds.length < 6) return;
    const text = (i: number) => clean($(tds[i]).text());
    const link = (i: number) => safeUrl($(tds[i]).find("a[href]").first().attr("href"), baseUrl);
    const specs = (i: number) =>
      splitSpecializations(
        ($(tds[i]).html() ?? "")
          .replace(/<br\s*\/?>/gi, "\n")
          .replace(/<\/p>/gi, "\n")
          .replace(/<[^>]+>/g, " ")
          .replace(/&nbsp;/g, " "),
      ).map((s) => cheerio.load(s, null, false).root().text());

    let row: NttProgram | null = null;
    if (tds.length >= 8 && /^\d{7}$/.test(text(1))) {
      row = {
        code: text(1),
        name: text(2),
        specializations: specs(3),
        nameEn: text(4),
        decisionUrl: link(5),
        curriculumUrl: link(6),
        descriptionUrl: link(7),
      };
    } else if (tds.length >= 6 && prev && !/^\d{7}$/.test(text(1))) {
      row = {
        code: prev.code,
        name: prev.name,
        specializations: specs(1),
        nameEn: text(2) || prev.nameEn,
        decisionUrl: link(3),
        curriculumUrl: link(4),
        descriptionUrl: link(5),
      };
    }
    if (row) {
      programs.push(row);
      prev = row;
    }
  });
  return programs;
}
