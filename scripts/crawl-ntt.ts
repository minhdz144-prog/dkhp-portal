/**
 * Thu thập dữ liệu CÔNG KHAI từ cổng Phòng Quản lý Đào tạo – Trường ĐH Nguyễn Tất Thành
 * → data/ntt/*.json (+ ảnh trong public/images/tin-tuc/). scripts/seed.ts đọc từ đây.
 *
 * Nguyên tắc (docs/PROMPT_KHOI_DONG.md mục 0b):
 *  - Chỉ trang công khai, KHÔNG thu thập dữ liệu cá nhân (bài có mã số SV bị bỏ qua).
 *  - Lấy vừa đủ demo (~6 tin/chuyên mục), tuần tự, giãn cách ≥ 1,5 giây, có cache.
 *  - Mỗi tin lưu `sourceUrl` để hiển thị "Nguồn … – Xem bài gốc".
 *
 * Chạy:  npm run crawl                 (dùng cache nếu đã có)
 *        npm run crawl -- --refresh    (tải mới toàn bộ)
 *        npm run crawl -- --per-category=4
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import * as cheerio from "cheerio";
import {
  NTT_SOURCE_NAME,
  type NttNews,
  type NttNewsCategory,
  type NttRegulation,
  type NttSite,
} from "../src/types/ntt-data";
import { PoliteFetcher } from "./crawl/http";
import { isRasterDataUri } from "./crawl/sanitize";
import {
  detectCaptcha,
  facultiesFromMenu,
  makeExcerpt,
  parseArticle,
  parseCategoryList,
  parseFooter,
  parseMajorsTable,
  parseMenu,
  parseProgramsTable,
  splitTitleTag,
  type ListItem,
} from "./crawl/parse";

// ───────────────────────────── Cấu hình ─────────────────────────────

const BASE = "https://phongdaotao.ntt.edu.vn";
const USER_AGENT = "LoTrinh-ThesisBot/1.0 (khoa luan tot nghiep; crawl nhe, co gian cach)";
const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, "data", "ntt");
const IMAGE_DIR = path.join(ROOT, "public", "images", "tin-tuc");
const CACHE_DIR = path.join(ROOT, ".cache", "ntt");
const MIN_INTERVAL_MS = 1_500;
const MAX_IMAGES = 60;
const MAX_IMAGE_BYTES = 3 * 1024 * 1024;

/** Chuyên mục tin: slug của Ntt.site ↔ slug trên trang gốc. */
const NEWS_CATEGORIES: Omit<NttNewsCategory, "sourceUrl" | "sourceTotal">[] = [
  { slug: "dao-tao", name: "Đào tạo", sourceSlug: "dao-tao" },
  { slug: "lich-hoc-lich-thi", name: "Lịch học, lịch thi", sourceSlug: "thoi-khoa-bieu-dang-ky-hoc-phan-dong-hoc-phi" },
  { slug: "tan-sinh-vien", name: "Tân sinh viên", sourceSlug: "tan-sinh-vien" },
  { slug: "hoc-phi", name: "Học phí", sourceSlug: "hoc-phi" },
  { slug: "hoc-vu", name: "Học vụ", sourceSlug: "hoc-vu" },
  { slug: "tot-nghiep", name: "Tốt nghiệp", sourceSlug: "tot-nghiep" },
  { slug: "cong-tac-sinh-vien", name: "Công tác sinh viên", sourceSlug: "cong-tac-sinh-vien" },
  { slug: "tuyen-sinh", name: "Tuyển sinh", sourceSlug: "tuyen-sinh" },
];

/** Nhóm "Văn bản, quy định" — chỉ lấy danh sách (tiêu đề, ngày, link gốc). */
const REGULATION_GROUPS = [
  { sourceSlug: "nttu", group: "Quy định của Trường" },
  { sourceSlug: "bo-gddt", group: "Bộ Giáo dục và Đào tạo" },
  { sourceSlug: "chinh-phu", group: "Chính phủ" },
  { sourceSlug: "luat", group: "Luật" },
];
const REGULATIONS_PER_GROUP = 8;

// ───────────────────────────── Tiện ích ─────────────────────────────

const args = process.argv.slice(2);
const refresh = args.includes("--refresh");
const perCategoryArg = args.find((a) => a.startsWith("--per-category="));
const PER_CATEGORY = perCategoryArg ? Math.max(1, Number(perCategoryArg.split("=")[1]) || 6) : 6;

const fetcher = new PoliteFetcher({
  userAgent: USER_AGENT,
  minIntervalMs: MIN_INTERVAL_MS,
  cacheDir: CACHE_DIR,
  refresh,
});

const warnings: string[] = [];
function warn(message: string) {
  warnings.push(message);
  console.warn(`  ⚠ ${message}`);
}

const categoryUrl = (sourceSlug: string) => `${BASE}/sinh-vien/dm-tin-tuc/${sourceSlug}.html`;
const slugFromUrl = (url: string) => new URL(url).pathname.split("/").pop()!.replace(/\.html$/, "");

/** Dấu hiệu dữ liệu cá nhân: ≥ 3 dãy 10 chữ số (mã số sinh viên NTTU dạng 10 chữ số). */
function looksLikePersonalData(text: string) {
  return (text.match(/\b\d{10}\b/g) ?? []).length >= 3;
}

async function writeJson(name: string, data: unknown) {
  await mkdir(OUT_DIR, { recursive: true });
  await writeFile(path.join(OUT_DIR, name), `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

let imageCount = 0;

/** Ghi ảnh base64 nhúng trong HTML ra file (không cần request mạng). */
async function saveDataUri(dataUri: string, dest: string): Promise<boolean> {
  const buffer = Buffer.from(dataUri.slice(dataUri.indexOf(",") + 1), "base64");
  if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) return false;
  await mkdir(path.dirname(dest), { recursive: true });
  await writeFile(dest, buffer);
  return true;
}

/**
 * Đưa ảnh nội dung về máy: ảnh từ tên miền của trường → tải về; ảnh base64 nhúng → giải mã ra file.
 * Thay `src` bằng đường dẫn cục bộ. Ảnh base64 không lưu được bị bỏ (tránh phình news.json).
 */
async function localizeImages(slug: string, contentHtml: string) {
  const $ = cheerio.load(contentHtml, null, false);
  const local: string[] = [];
  let index = 0;

  for (const img of $("img").toArray()) {
    const src = $(img).attr("src") ?? "";
    const isDataUri = isRasterDataUri(src);
    let saved = false;

    if (imageCount < MAX_IMAGES) {
      if (isDataUri) {
        const ext = `.${/^data:image\/(\w+)/i.exec(src)?.[1]?.toLowerCase().replace("jpeg", "jpg") ?? "png"}`;
        const fileName = `${slug.slice(0, 80)}-${++index}${ext}`;
        saved = await saveDataUri(src, path.join(IMAGE_DIR, fileName));
        if (saved) local.push(`/images/tin-tuc/${fileName}`);
      } else {
        const url = new URL(src);
        const isSchoolHost = url.hostname.endsWith("ntt.edu.vn");
        const isPlaceholder = /NO-IMAGE|new\.gif/i.test(url.pathname);
        if (isSchoolHost && !isPlaceholder) {
          const ext = (/\.(jpe?g|png|webp|gif)$/i.exec(url.pathname)?.[0] ?? ".jpg").toLowerCase();
          const fileName = `${slug.slice(0, 80)}-${++index}${ext}`;
          saved = await fetcher.download(src, path.join(IMAGE_DIR, fileName), MAX_IMAGE_BYTES);
          if (saved) local.push(`/images/tin-tuc/${fileName}`);
        }
      }
    }

    if (saved) {
      imageCount++;
      $(img).attr("src", local[local.length - 1]);
    } else if (isDataUri) {
      $(img).remove();
    }
  }
  return { contentHtml: $.root().html() ?? contentHtml, thumbnail: local[0] ?? null };
}

// ───────────────────────────── Các bước ─────────────────────────────

async function crawlHome() {
  console.log("1/5 Trang chủ: menu, footer, khoa/viện…");
  const { html, finalUrl } = await fetcher.getHtml(`${BASE}/`);
  const menu = parseMenu(html, BASE);
  const footer = parseFooter(html);
  if (menu.length === 0) warn("Không đọc được menu — có thể trang gốc đã đổi cấu trúc (ul.menu_news).");
  return {
    menu,
    footer,
    faculties: facultiesFromMenu(menu),
    observations: {
      loginHasCaptcha: detectCaptcha(html),
      rootRedirectsTo: finalUrl !== `${BASE}/` ? finalUrl : null,
    },
  };
}

async function crawlCategories() {
  console.log(`2/5 Danh sách tin theo ${NEWS_CATEGORIES.length} chuyên mục…`);
  const categories: NttNewsCategory[] = [];
  const picked: { item: ListItem; category: string }[] = [];
  const taken = new Set<string>();

  for (const cat of NEWS_CATEGORIES) {
    const sourceUrl = categoryUrl(cat.sourceSlug);
    try {
      const { html } = await fetcher.getHtml(sourceUrl);
      const { items, total } = parseCategoryList(html, BASE);
      categories.push({ ...cat, sourceUrl, sourceTotal: total });
      const fresh = items.filter((i) => !taken.has(i.url)).slice(0, PER_CATEGORY);
      fresh.forEach((item) => {
        taken.add(item.url);
        picked.push({ item, category: cat.slug });
      });
      console.log(`  • ${cat.name}: chọn ${fresh.length}/${items.length} (tổng trên trang gốc: ${total ?? "?"})`);
    } catch (error) {
      warn(`Chuyên mục "${cat.name}" lỗi: ${(error as Error).message}`);
    }
  }
  return { categories, picked };
}

async function crawlArticles(picked: { item: ListItem; category: string }[]) {
  console.log(`3/5 Chi tiết ${picked.length} bài viết (giãn cách ${MIN_INTERVAL_MS / 1000}s)…`);
  const news: NttNews[] = [];
  let skippedPersonal = 0;

  for (const [i, { item, category }] of picked.entries()) {
    const slug = slugFromUrl(item.url);
    process.stdout.write(`  [${String(i + 1).padStart(2)}/${picked.length}] ${slug.slice(0, 70)}\n`);
    try {
      const { html } = await fetcher.getHtml(item.url);
      const article = parseArticle(html, item.url);
      if (!article) {
        warn(`Không đọc được nội dung: ${item.url}`);
        continue;
      }
      if (looksLikePersonalData(article.text)) {
        skippedPersonal++;
        warn(`Bỏ qua (có dấu hiệu dữ liệu cá nhân): ${slug}`);
        continue;
      }
      const { tag, title } = splitTitleTag(article.rawTitle || item.title);
      const { contentHtml, thumbnail } = await localizeImages(slug, article.contentHtml);
      const publishedAt = article.publishedAt ?? item.publishedAt;
      if (!publishedAt) warn(`Thiếu ngày đăng: ${slug}`);

      news.push({
        slug,
        title,
        tag,
        category,
        publishedAt: publishedAt ?? new Date().toISOString(),
        views: article.views,
        excerpt: makeExcerpt(article.text || title),
        contentHtml,
        thumbnail,
        attachments: article.attachments,
        sourceUrl: item.url,
      });
    } catch (error) {
      warn(`Lỗi tải ${item.url}: ${(error as Error).message}`);
    }
  }
  news.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
  return { news, skippedPersonal };
}

async function crawlRegulations(): Promise<NttRegulation[]> {
  console.log("4/5 Văn bản, quy định (chỉ danh sách)…");
  const result: NttRegulation[] = [];
  for (const g of REGULATION_GROUPS) {
    try {
      const { html } = await fetcher.getHtml(categoryUrl(g.sourceSlug));
      const { items } = parseCategoryList(html, BASE);
      for (const item of items.slice(0, REGULATIONS_PER_GROUP)) {
        result.push({ title: item.title, group: g.group, publishedAt: item.publishedAt, sourceUrl: item.url });
      }
      console.log(`  • ${g.group}: ${Math.min(items.length, REGULATIONS_PER_GROUP)} văn bản`);
    } catch (error) {
      warn(`Nhóm văn bản "${g.group}" lỗi: ${(error as Error).message}`);
    }
  }
  return result;
}

/** Lấy bài MỚI NHẤT trong 1 chuyên mục (vd: "Năm 2025", "Ngành đào tạo… khóa 2025"). */
async function latestArticleOf(sourceSlug: string) {
  const { html } = await fetcher.getHtml(categoryUrl(sourceSlug));
  const first = parseCategoryList(html, BASE).items[0];
  if (!first) throw new Error(`Chuyên mục ${sourceSlug} không có bài nào`);
  return { item: first, html: (await fetcher.getHtml(first.url)).html };
}

async function crawlMajorsAndPrograms() {
  console.log("5/5 Danh mục ngành + bảng chương trình đào tạo…");
  const majorsPage = await latestArticleOf("danh-muc-nganh-dao-tao");
  const majors = parseMajorsTable(majorsPage.html);
  console.log(`  • ${majorsPage.item.title}: ${majors.length} ngành`);

  const programsPage = await latestArticleOf("chuong-trinh-dao-tao");
  const programs = parseProgramsTable(programsPage.html, BASE);
  const cohort = Number(/(\d{4})\s*$/.exec(programsPage.item.title)?.[1]) || null;
  console.log(`  • ${programsPage.item.title}: ${programs.length} dòng CTĐT`);

  if (majors.length === 0) warn("Không đọc được bảng danh mục ngành.");
  if (programs.length === 0) warn("Không đọc được bảng chương trình đào tạo.");

  return {
    majors,
    programs: { cohort, title: programsPage.item.title, sourceUrl: programsPage.item.url, programs },
    majorsSource: majorsPage.item.url,
  };
}

// ───────────────────────────── Chạy ─────────────────────────────

async function main() {
  const startedAt = Date.now();
  console.log(`Thu thập dữ liệu công khai từ ${BASE}${refresh ? " (tải mới)" : " (có cache)"}\n`);

  const home = await crawlHome();
  const { categories, picked } = await crawlCategories();
  const { news, skippedPersonal } = await crawlArticles(picked);
  const regulations = await crawlRegulations();
  const { majors, programs, majorsSource } = await crawlMajorsAndPrograms();

  const crawledAt = new Date().toISOString();
  const site: NttSite = {
    crawledAt,
    sourceName: NTT_SOURCE_NAME,
    sourceUrl: BASE,
    menu: home.menu,
    contact: home.footer.contact,
    campuses: home.footer.campuses,
    newsCategories: categories,
    observations: home.observations,
  };

  await writeJson("site.json", site);
  await writeJson("news.json", news);
  await writeJson("faculties.json", home.faculties);
  await writeJson("majors.json", { crawledAt, sourceUrl: majorsSource, majors });
  await writeJson("programs.json", { crawledAt, ...programs });
  await writeJson("regulations.json", regulations);

  const stats = fetcher.getStats();
  const seconds = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log("\n✔ Hoàn tất → data/ntt/");
  console.log(
    `  Tin: ${news.length} · Khoa/Viện: ${home.faculties.length} · Ngành: ${majors.length} · ` +
      `Dòng CTĐT: ${programs.programs.length} · Văn bản: ${regulations.length} · Ảnh: ${imageCount}`,
  );
  console.log(
    `  Request mạng: ${stats.network} · Dùng cache: ${stats.cached} · Lỗi: ${stats.failed} · ` +
      `Bỏ qua vì dữ liệu cá nhân: ${skippedPersonal} · Thời gian: ${seconds}s`,
  );
  if (warnings.length) console.log(`  Cảnh báo: ${warnings.length} (xem các dòng ⚠ ở trên)`);
}

main().catch((error: unknown) => {
  console.error("✘ Crawl thất bại:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
