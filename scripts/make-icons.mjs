/**
 * DỰNG BỘ ICON (T11.01) từ chính hình `LogoMark` (src/components/brand/logo.tsx) — chạy TAY 1 lần rồi COMMIT kết quả
 * (không chạy lúc build): `node scripts/make-icons.mjs`
 *
 *  - src/app/icon.svg                       tab trình duyệt (màu cố định — tệp đứng riêng, không đọc được token CSS)
 *  - src/app/favicon.ico                    ICO chứa PNG 16 / 32 / 48
 *  - src/app/apple-icon.png                 180 × 180, kín nền (iOS tự bo góc, tô đen phần trong suốt)
 *  - public/brand/icon-{192,512}.png        manifest (nền trong suốt ngoài khung bo góc)
 *  - public/brand/icon-maskable-512.png     Android cắt theo mặt nạ → nền kín, hình nằm trong vùng an toàn 80 %
 *
 * Không thư viện mới: chụp bằng Edge có sẵn qua Playwright; đầu tệp ICO + bỏ kênh alpha tự viết bằng `node:zlib`.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, deflateSync, inflateSync } from "node:zlib";
import { chromium } from "@playwright/test";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TEAL = "#0f766e"; // --primary (src/lib/brand.ts THEME_COLOR)
const CORAL = "#f97360"; // --coral
const WHITE = "#ffffff"; // --primary-foreground

/** Hình bên trong lấy từ CHÍNH LogoMark → sửa logo mà quên dựng lại icon thì vitest đỏ. */
const logo = readFileSync(path.join(ROOT, "src/components/brand/logo.tsx"), "utf8");
const d = /<path\s+d="([^"]+)"/.exec(logo)?.[1];
if (!d) throw new Error("Không đọc được <path d> của LogoMark");

const glyph =
  `<path d="${d}" fill="none" stroke="${WHITE}" stroke-width="2.5" stroke-linecap="round"/>` +
  `<circle cx="9" cy="23" r="2.5" fill="${CORAL}"/><circle cx="16" cy="8" r="2.5" fill="${WHITE}"/>`;
const svg = (body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">${body}</svg>\n`;
const rounded = svg(`<rect width="32" height="32" rx="9" fill="${TEAL}"/>${glyph}`);
const square = svg(`<rect width="32" height="32" fill="${TEAL}"/>${glyph}`);
// Hình LogoMark nằm trong ô 5,5…25,5 → thu 0,85 quanh tâm: mọi nét trong vòng tròn an toàn (bán kính 40 % cạnh = 12,8)
const maskable = svg(
  `<rect width="32" height="32" fill="${TEAL}"/><g transform="translate(16 16) scale(0.85) translate(-16 -15.5)">${glyph}</g>`,
);

/** PNG RGBA 8-bit (Chromium xuất loại 6) → RGB loại 2, dùng cho icon PHẢI kín nền. */
function dropAlpha(png) {
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  const type = png[25];
  if (type === 2) return png;
  if (type !== 6 || png[24] !== 8 || png[28] !== 0) throw new Error(`PNG không hỗ trợ (loại ${type})`);
  const idat = [];
  for (let at = 8; at < png.length; ) {
    const len = png.readUInt32BE(at);
    if (png.toString("ascii", at + 4, at + 8) === "IDAT") idat.push(png.subarray(at + 8, at + 8 + len));
    at += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * 4;
  const px = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const cur = raw[y * (stride + 1) + 1 + x];
      const a = x >= 4 ? px[y * stride + x - 4] : 0;
      const b = y > 0 ? px[(y - 1) * stride + x] : 0;
      const c = x >= 4 && y > 0 ? px[(y - 1) * stride + x - 4] : 0;
      const p = a + b - c;
      const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
      const paeth = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      px[y * stride + x] = (cur + [0, a, b, (a + b) >> 1, paeth][filter]) & 0xff;
    }
  }
  const row = width * 3 + 1;
  const out = Buffer.alloc(row * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * stride + x * 4;
      if (px[i + 3] !== 255) throw new Error(`Icon kín nền mà điểm (${x},${y}) trong suốt`);
      px.copy(out, y * row + 1 + x * 3, i, i + 3);
    }
  }
  const chunk = (name, data) => {
    const body = Buffer.concat([Buffer.from(name, "ascii"), data]);
    const buf = Buffer.alloc(body.length + 8);
    buf.writeUInt32BE(data.length, 0);
    body.copy(buf, 4);
    buf.writeUInt32BE(crc32(body), body.length + 4);
    return buf;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    png.subarray(0, 8),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(out, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** Tệp ICO chứa thẳng PNG (Windows Vista trở lên + mọi trình duyệt đọc được). */
function ico(images) {
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ size, data }, i) => {
    const at = 6 + 16 * i;
    head[at] = size;
    head[at + 1] = size;
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(data.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...images.map((p) => p.data)]);
}

const browser = await chromium.launch({ channel: "msedge" });

async function png(source, size, opaque = false) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  const css = `html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}`;
  await page.setContent(`<style>${css}</style>${source}`);
  const buf = await page.screenshot({ omitBackground: true });
  await page.close();
  return opaque ? dropAlpha(buf) : buf;
}

function write(file, data) {
  const full = path.join(ROOT, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, data);
  console.log(`✓ ${file} (${data.length} byte)`);
}

try {
  write("src/app/icon.svg", rounded);
  const sizes = [];
  for (const size of [16, 32, 48]) sizes.push({ size, data: await png(rounded, size) });
  write("src/app/favicon.ico", ico(sizes));
  write("src/app/apple-icon.png", await png(square, 180, true));
  write("public/brand/icon-192.png", await png(rounded, 192));
  write("public/brand/icon-512.png", await png(rounded, 512));
  write("public/brand/icon-maskable-512.png", await png(maskable, 512, true));
} finally {
  await browser.close();
}
