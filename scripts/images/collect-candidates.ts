/**
 * GOM ẢNH ỨNG VIÊN (Gđ 16, T16.01) — chạy TAY 1 lần để CHỌN ảnh, kết quả KHÔNG commit (`.cache/anh-ung-vien/`, gitignore).
 *   node --import tsx scripts/images/collect-candidates.ts [nhóm…]
 *
 * 1. Mỗi nhóm = 1 danh sách trang: trang tin theo chủ đề của ntt.edu.vn + trang chủ website từng khoa/viện
 *    (`data/ntt/faculties.json`). Tải HTML (cache `.cache/anh-ung-vien/html/`, dùng lại `PoliteFetcher` của crawl).
 * 2. Gom URL `…/wp-content/uploads/….jpg` (cả `srcset`, `data-src`, `background-image`), bỏ hậu tố `-WxH` → URL tệp GỐC;
 *    giữ bản thu nhỏ ~300–800px làm ảnh xem trước (KHÔNG tải tệp gốc ở bước này — vài MB/ảnh).
 * 3. Tải ảnh xem trước (tuần tự, giãn cách 400 ms, User-Agent chung), ≤ `MAX_PER_GROUP` ảnh/nhóm.
 * 4. Dựng BẢNG ẢNH (contact sheet) mỗi nhóm bằng `sharp` → Claude xem, chọn tay, ghi vào `src/lib/public-images.ts`.
 *    `manifest.json` ghi số thứ tự ↔ URL gốc ↔ trang nguồn.
 *
 * Ảnh banner/poster có chữ in sẵn, logo, ảnh bệnh nhân/trẻ em, ảnh cận mặt 1 người → LOẠI khi chọn (plan Ràng buộc 4).
 * `sharp` là phụ thuộc gián tiếp của Next (không khai trong package.json) — Next bỏ `sharp` thì script lỗi rõ ràng.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import faculties from "../../data/ntt/faculties.json";
import { PoliteFetcher } from "../crawl/http";

const ROOT = process.cwd();
const OUT = path.join(ROOT, ".cache/anh-ung-vien");
const MAX_PER_GROUP = 48;
const USER_AGENT = "Mozilla/5.0 (compatible; NttSiteThesisImageSurvey/1.0; gian cach 400ms)";

/** Trang tin ntt.edu.vn theo chủ đề (dò 01/12 từ trang chủ) — tốt nghiệp, tân SV, lớp học, thi, thư viện, khuôn viên… */
const NTT_PAGES = [
  "https://ntt.edu.vn/",
  "https://ntt.edu.vn/le-tot-nghiep-dot-1-nam-2026/",
  "https://ntt.edu.vn/le-khai-giang-nam-hoc-2026-2027/",
  "https://ntt.edu.vn/quy-trinh-nhap-hoc-tai-truong-dh-nguyen-tat-thanh/",
  "https://ntt.edu.vn/khong-gian-hoc-tap-nhin-la-me-o-truong-dh-nguyen-tat-thanh/",
  "https://ntt.edu.vn/co-ngoi-thuc-hanh-cua-cac-linh-vuc-dao-tao-tai-nttu/",
  "https://ntt.edu.vn/tien-ich/",
  "https://ntt.edu.vn/tien-ich-2/",
  "https://ntt.edu.vn/tien-ich-3/",
  "https://ntt.edu.vn/tien-ich-khu-cong-nghe-cao/",
  "https://ntt.edu.vn/gioi-thieu-chung/",
  "https://ntt.edu.vn/ky-thi-nang-khieu-nghe-thuat-truong-dh-nguyen-tat-thanh/",
  "https://ntt.edu.vn/nttu-nuoi-duong-nghien-cuu-khoa-hoc-sinh-vien-gianh-9-giai-thuong-toan-quoc/",
  "https://ntt.edu.vn/sinh-vien-nttu-dua-y-tuong-khoi-nghiep-den-gan-thi-truong-so/",
  "https://ntt.edu.vn/khoa-hoc-ky-thuat-va-cong-nghe/",
  "https://ntt.edu.vn/khoa-hoc-nhan-van/",
  "https://ntt.edu.vn/khoa-hoc-xa-hoi-2/",
  "https://ntt.edu.vn/khoa-hoc-y-duoc/",
];

type Candidate = { n: number; original: string; preview: string; minWidth: number; page: string; file: string };

const UPLOAD_RE = /(?:https?:)?(?:\/\/[a-z0-9.-]+)?\/wp-content\/uploads\/[^"'\s)<>,]+?\.jpe?g/gi;
const SIZE_SUFFIX = /-(\d+)x(\d+)(?=\.jpe?g$)/i;

function absolute(raw: string, page: string): string {
  const u = new URL(raw.startsWith("//") ? `https:${raw}` : raw, page);
  u.protocol = "https:";
  return u.toString();
}

/** Gom URL ảnh trong HTML → { gốc → (bản xem trước, bề rộng tối thiểu đã thấy) }. */
function extract(html: string, page: string) {
  const map = new Map<string, { preview: string; previewW: number; minWidth: number }>();
  // srcset "url 1024w" cho biết tệp gốc ≥ 1024px
  const widths = new Map<string, number>();
  for (const m of html.matchAll(/([^\s"',]+\.jpe?g)\s+(\d+)w/gi)) widths.set(absolute(m[1]!, page), Number(m[2]));
  for (const m of html.matchAll(UPLOAD_RE)) {
    let url: string;
    try {
      url = absolute(m[0], page);
    } catch {
      continue;
    }
    if (/logo|icon|favicon|avatar|banner-top|placeholder/i.test(url)) continue;
    const size = SIZE_SUFFIX.exec(url);
    const original = url.replace(SIZE_SUFFIX, "");
    const w = size ? Number(size[1]) : (widths.get(url) ?? 0);
    const cur = map.get(original) ?? { preview: original, previewW: 0, minWidth: 0 };
    cur.minWidth = Math.max(cur.minWidth, w, widths.get(url) ?? 0);
    // bản xem trước: thu nhỏ 300–800px (nhẹ); không có thì dùng tệp gốc
    if (size && w >= 300 && w <= 800 && (cur.previewW === 0 || Math.abs(w - 500) < Math.abs(cur.previewW - 500))) {
      cur.preview = url;
      cur.previewW = w;
    }
    map.set(original, cur);
  }
  return map;
}

async function contactSheet(items: Candidate[], dest: string, title: string) {
  const COLS = 6;
  const W = 240;
  const H = 160;
  const PAD = 6;
  const rows = Math.ceil(items.length / COLS);
  const width = COLS * (W + PAD) + PAD;
  const height = rows * (H + PAD + 18) + PAD + 28;
  const layers: { input: Buffer; left: number; top: number }[] = [];
  const labels: string[] = [`<text x="8" y="20" font-size="16" font-family="Arial" fill="#000">${title}</text>`];
  for (const [i, it] of items.entries()) {
    const x = PAD + (i % COLS) * (W + PAD);
    const y = 28 + PAD + Math.floor(i / COLS) * (H + PAD + 18);
    try {
      const buf = await sharp(it.file).rotate().resize(W, H, { fit: "contain", background: "#ddd" }).jpeg().toBuffer();
      layers.push({ input: buf, left: x, top: y });
    } catch {
      /* tệp hỏng → ô trống */
    }
    labels.push(
      `<text x="${x + 2}" y="${y + H + 14}" font-size="13" font-family="Arial" fill="#000">#${it.n} ≥${it.minWidth || "?"}px</text>`,
    );
  }
  const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${labels.join("")}</svg>`);
  layers.push({ input: svg, left: 0, top: 0 });
  await sharp({ create: { width, height, channels: 3, background: "#fff" } })
    .composite(layers)
    .jpeg({ quality: 80 })
    .toFile(dest);
}

async function main() {
  const only = process.argv.slice(2);
  const fetcher = new PoliteFetcher({
    userAgent: USER_AGENT,
    minIntervalMs: 400,
    cacheDir: path.join(OUT, "html"),
    refresh: false,
    retries: 1,
  });
  // mỗi trang tin ntt.edu.vn là 1 nhóm (trang chủ có > 200 ảnh, toàn banner — gộp chung thì trang chủ chiếm hết suất)
  const groups: { id: string; pages: string[] }[] = [
    ...NTT_PAGES.map((p) => ({ id: `ntt-${new URL(p).pathname.split("/").filter(Boolean)[0]?.slice(0, 28) ?? "chu"}`, pages: [p] })),
    ...faculties
      .filter((f) => /^https:\/\/([a-z0-9-]+\.)*ntt\.edu\.vn\//.test(f.website))
      .map((f) => ({ id: f.slug, pages: [f.website] })),
  ];
  const manifestFile = path.join(OUT, "manifest.json");
  const manifest: Record<string, Candidate[]> = JSON.parse(await readFile(manifestFile, "utf8").catch(() => "{}"));

  for (const g of groups) {
    if (only.length > 0 && !only.includes(g.id)) continue;
    const found = new Map<string, { preview: string; minWidth: number; page: string }>();
    for (const page of g.pages) {
      try {
        const { html, finalUrl } = await fetcher.getHtml(page);
        for (const [orig, v] of extract(html, finalUrl)) if (!found.has(orig)) found.set(orig, { ...v, page });
      } catch (e) {
        console.warn(`  ! ${page}: ${(e as Error).message}`);
      }
    }
    const dir = path.join(OUT, g.id);
    await mkdir(dir, { recursive: true });
    const items: Candidate[] = [];
    let n = 0;
    for (const [original, v] of found) {
      if (items.length >= MAX_PER_GROUP) break;
      n++;
      const file = path.join(dir, `${String(n).padStart(2, "0")}.jpg`);
      if (await fetcher.download(v.preview, file, 8 * 1024 * 1024)) {
        items.push({ n, original, preview: v.preview, minWidth: v.minWidth, page: v.page, file });
      }
    }
    manifest[g.id] = items;
    if (items.length > 0) await contactSheet(items, path.join(OUT, `bang-${g.id}.jpg`), `${g.id} (${items.length})`);
    console.log(`${g.id}: ${found.size} ảnh tìm thấy, ${items.length} đã tải`);
    await writeFile(manifestFile, JSON.stringify(manifest, null, 1));
  }
  console.log("Thống kê mạng:", fetcher.getStats());
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
