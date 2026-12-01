/**
 * DỰNG ẢNH TRANG CÔNG KHAI từ danh mục (Gđ 16 — ADR G16-3) — chạy TAY khi đổi danh mục rồi COMMIT kết quả:
 *   npm run images:build            (mọi ảnh)
 *   npm run images:build -- kn-cntt cm-hoc-phi   (chỉ vài khóa)
 *
 * Đọc `PUBLIC_IMAGES` (src/lib/public-images.ts) → tải `sourceUrl` (cache `.cache/anh-goc/`, tuần tự, giãn cách 400 ms,
 * User-Agent chung) → `sharp`: xoay theo EXIF → cắt `crop` (dải logo/website in sẵn) → thu nhỏ theo loại → JPEG mozjpeg,
 * hạ chất lượng từng nấc tới khi vừa ngân sách KB → `public/<file>`. KHÔNG giữ metadata (EXIF/GPS). Cùng đầu vào → cùng
 * tệp ra (kiểm bằng SHA-1 2 lần chạy). Bỏ qua `kind: "slide"` (tệp 24/11 có sẵn).
 *
 * `sharp` là phụ thuộc gián tiếp của Next (không khai trong package.json) — Next bỏ `sharp` thì script lỗi rõ ràng.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { PUBLIC_IMAGES, type PublicImage, type PublicImageKind } from "../../src/lib/public-images";

const ROOT = process.cwd();
const CACHE = path.join(ROOT, ".cache/anh-goc");
const USER_AGENT = "Mozilla/5.0 (compatible; NttSiteThesisImageSurvey/1.0; gian cach 400ms)";

/** Phải khớp `LIMITS` của tests/unit/public-images.test.ts. */
const TARGET: Record<Exclude<PublicImageKind, "slide">, { width: number; maxKB: number }> = {
  trang: { width: 1600, maxKB: 200 },
  "chuyen-muc": { width: 1600, maxKB: 200 },
  "khoi-nganh": { width: 960, maxKB: 120 },
  khoa: { width: 960, maxKB: 120 },
};

let lastFetch = 0;
async function original(url: string): Promise<Buffer> {
  const file = path.join(CACHE, `${createHash("sha1").update(url).digest("hex")}.jpg`);
  try {
    return await readFile(file);
  } catch {
    /* chưa có trong cache */
  }
  const wait = lastFetch + 400 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastFetch = Date.now();
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} khi tải ${url}`);
  if (!(res.headers.get("content-type") ?? "").startsWith("image/jpeg")) throw new Error(`Không phải JPEG: ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  await mkdir(CACHE, { recursive: true });
  await writeFile(file, buf);
  return buf;
}

async function build(key: string, img: PublicImage) {
  if (img.kind === "slide") return null;
  const target = TARGET[img.kind];
  const src = await original(img.sourceUrl);
  const meta = await sharp(src).metadata();
  // sharp.rotate() trước extract: crop tính trên ảnh ĐÃ xoay đúng chiều (như người xem thấy)
  const base = () => {
    let p = sharp(src).rotate();
    if (img.crop) p = p.extract(img.crop);
    return p.resize({ width: target.width, withoutEnlargement: true });
  };
  for (let quality = 80; quality >= 40; quality -= 4) {
    const out = await base().jpeg({ quality, mozjpeg: true }).toBuffer();
    if (out.length <= target.maxKB * 1024) {
      const dest = path.join(ROOT, "public", img.file);
      await mkdir(path.dirname(dest), { recursive: true });
      await writeFile(dest, out);
      const m = await sharp(out).metadata();
      return {
        key,
        goc: `${meta.width}×${meta.height}`,
        ra: `${m.width}×${m.height}`,
        kb: Math.round(out.length / 1024),
        q: quality,
        sha1: createHash("sha1").update(out).digest("hex").slice(0, 10),
      };
    }
  }
  throw new Error(`${key}: không nén được xuống ${target.maxKB} KB`);
}

async function main() {
  const only = process.argv.slice(2);
  const rows = [];
  for (const [key, img] of Object.entries(PUBLIC_IMAGES) as [string, PublicImage][]) {
    if (only.length > 0 && !only.includes(key)) continue;
    const r = await build(key, img);
    if (r) rows.push(r);
  }
  console.table(rows);
  const total = rows.reduce((s, r) => s + r.kb, 0);
  console.log(`${rows.length} ảnh, tổng ${(total / 1024).toFixed(2)} MB`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
