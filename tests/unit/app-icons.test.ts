import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";
import { THEME_COLOR } from "@/lib/brand";

/**
 * Icon riêng + manifest (T11.01). Tệp ảnh do `scripts/make-icons.mjs` dựng từ LogoMark rồi COMMIT — ở đây kiểm tệp thật:
 * không còn favicon gốc của create-next-app, đúng kích thước, manifest không trỏ tới tệp không có.
 */

/** SHA-256 của `favicon.ico` do create-next-app sinh ra (commit đầu tiên `ec7ad47`). */
const NEXT_DEFAULT_FAVICON = "c28fdd2a4f31e2dc64f653962286da5c82a4cdfc518b242d32812c624e9a19a4";

function pngSize(buf: Buffer): { width: number; height: number; alpha: boolean } {
  expect(buf.subarray(0, 8).toString("hex"), "chữ ký PNG").toBe("89504e470d0a1a0a");
  expect(buf.subarray(12, 16).toString("ascii")).toBe("IHDR");
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), alpha: buf[25] === 6 || buf[25] === 4 };
}

/** Các ảnh trong tệp ICO: kích thước ghi ở mục + dữ liệu PNG thật. */
function icoEntries(buf: Buffer) {
  expect(buf.readUInt16LE(0)).toBe(0);
  expect(buf.readUInt16LE(2), "loại 1 = ICO").toBe(1);
  const count = buf.readUInt16LE(4);
  return Array.from({ length: count }, (_, i) => {
    const at = 6 + i * 16;
    const size = buf.readUInt32LE(at + 8);
    const offset = buf.readUInt32LE(at + 12);
    return { declared: buf[at] || 256, png: buf.subarray(offset, offset + size) };
  });
}

describe("favicon.ico", () => {
  const ico = readFileSync("src/app/favicon.ico");

  it("không phải icon gốc của Next.js", () => {
    expect(createHash("sha256").update(ico).digest("hex")).not.toBe(NEXT_DEFAULT_FAVICON);
  });

  it("chứa đúng 3 ảnh PNG 16 / 32 / 48, kích thước khai = kích thước thật", () => {
    const entries = icoEntries(ico);
    expect(entries.map((e) => e.declared)).toEqual([16, 32, 48]);
    for (const e of entries) {
      const { width, height } = pngSize(e.png);
      expect([width, height]).toEqual([e.declared, e.declared]);
    }
  });
});

describe("icon.svg + apple-icon.png", () => {
  it("icon.svg là logo Ntt.site màu CỐ ĐỊNH (không class Tailwind — tệp đứng riêng), không script", () => {
    const svg = readFileSync("src/app/icon.svg", "utf8");
    expect(svg).toContain('viewBox="0 0 32 32"');
    expect(svg).toContain("#0f766e");
    expect(svg).not.toMatch(/class(Name)?=|<script|currentColor|var\(/);
  });

  it("icon.svg cùng hình với LogoMark (đường dẫn path trùng từng ký tự)", () => {
    const logo = readFileSync("src/components/brand/logo.tsx", "utf8");
    const d = /<path\s+d="([^"]+)"/.exec(logo)?.[1];
    expect(d).toBeTruthy();
    expect(readFileSync("src/app/icon.svg", "utf8")).toContain(`d="${d}"`);
  });

  it("apple-icon 180 × 180, KHÔNG nền trong suốt (iOS tô đen phần trong suốt)", () => {
    const { width, height, alpha } = pngSize(readFileSync("src/app/apple-icon.png"));
    expect([width, height, alpha]).toEqual([180, 180, false]);
  });
});

describe("manifest.webmanifest", () => {
  const m = manifest();

  it("mở ở trang chủ, tiếng Việt, hiển thị như ứng dụng, tên Ntt.site, không chữ demo", () => {
    expect(m).toMatchObject({ name: "Ntt.site", short_name: "Ntt.site", lang: "vi", display: "standalone", start_url: "/", scope: "/" });
    expect(JSON.stringify(m)).not.toMatch(/demo/i);
    expect(m.description).toMatch(/không phải trang chính thức/);
  });

  it("đủ 192, 512 và maskable 512; mọi tệp có thật, đúng kích thước khai", () => {
    const icons = m.icons ?? [];
    const key = icons.map((i) => `${i.sizes}/${i.purpose ?? "any"}`).sort();
    expect(key).toEqual(["192x192/any", "512x512/any", "512x512/maskable"]);
    for (const icon of icons) {
      const file = `public${icon.src}`;
      expect(existsSync(file), file).toBe(true);
      const { width, height, alpha } = pngSize(readFileSync(file));
      expect(`${width}x${height}`).toBe(icon.sizes);
      expect(icon.type).toBe("image/png");
      if (icon.purpose === "maskable") expect(alpha, "maskable phải kín nền").toBe(false);
    }
  });

  it("màu thanh tiêu đề 1 giá trị cố định, trùng nhau ở manifest và <meta name=theme-color> (không khai theo media)", () => {
    expect(m.theme_color).toBe(THEME_COLOR);
    // layout dùng next/font → không import được ở vitest: đọc nguồn (giá trị thật trên trang: E2E install.spec)
    expect(readFileSync("src/app/layout.tsx", "utf8")).toMatch(/viewport: Viewport = { themeColor: THEME_COLOR }/);
    expect(readFileSync("src/app/globals.css", "utf8")).toContain(`--primary: ${THEME_COLOR};`);
  });
});

describe("dọn tệp mẫu", () => {
  it("không còn SVG mẫu của create-next-app trong public/", () => {
    const names = readdirSync("public");
    for (const f of ["file.svg", "globe.svg", "next.svg", "vercel.svg", "window.svg"]) expect(names).not.toContain(f);
  });

  it("không có service worker (không hứa dùng ngoại tuyến)", () => {
    expect(readdirSync("public").filter((f) => /^(sw|service-?worker)/i.test(f))).toEqual([]);
  });
});
