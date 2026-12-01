import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { FIELD_GROUPS } from "@/lib/fields-of-study";
import { HERO_SLIDES } from "@/lib/home-hero";
import { NEWS_CATEGORIES } from "@/lib/news-categories";
import {
  FACULTY_IMAGE,
  FIELD_GROUP_IMAGE,
  NEWS_CATEGORY_IMAGE,
  PAGE_IMAGE,
  PAGE_IMAGE_KEYS,
  PUBLIC_IMAGES,
  type PublicImage,
  type PublicImageKind,
} from "@/lib/public-images";
import faculties from "../../data/ntt/faculties.json";

/**
 * Gđ 16 (T16.01) — DANH MỤC ẢNH CÔNG KHAI là nguồn sự thật cho: tệp ảnh, mô tả, NGUỒN (ghi ở /gioi-thieu#nguon-anh) và
 * ánh xạ chuyên mục / khối ngành / khoa / trang → ảnh. Canh: đủ ánh xạ, tệp thật (JPEG, cỡ theo loại), nguồn thuộc
 * ntt.edu.vn, không trùng tệp, không ảnh "mồ côi". Ảnh hiển thị ⊂ danh mục do E2E `public-images.spec.ts` canh.
 */
const ROOT = path.resolve(__dirname, "../..");
const entries = Object.entries(PUBLIC_IMAGES) as [string, PublicImage][];

/** Bề rộng/cao ảnh JPEG đọc từ khung SOF (không cần thư viện). */
function jpegSize(buf: Buffer): { width: number; height: number } {
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) {
      i++;
      continue;
    }
    const marker = buf[i + 1]!;
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    }
    i += 2 + buf.readUInt16BE(i + 2);
  }
  throw new Error("Không tìm thấy khung SOF");
}

/** Cỡ tối đa theo loại: dải đầu trang (trang, chuyên mục — chuyên mục cũng là dải đầu trang chuyên mục) vs thẻ. */
const LIMITS: Record<PublicImageKind, { dir: string; maxWidth: number; minWidth: number; maxKB: number }> = {
  trang: { dir: "trang", maxWidth: 1600, minWidth: 1200, maxKB: 200 },
  "chuyen-muc": { dir: "chuyen-muc", maxWidth: 1600, minWidth: 1200, maxKB: 200 },
  "khoi-nganh": { dir: "khoi-nganh", maxWidth: 960, minWidth: 800, maxKB: 120 },
  khoa: { dir: "khoa", maxWidth: 960, minWidth: 800, maxKB: 120 },
  slide: { dir: "trang-chu", maxWidth: 1920, minWidth: 1600, maxKB: 250 },
};

describe("danh mục ảnh công khai (PUBLIC_IMAGES)", () => {
  it("mỗi chuyên mục thông báo có 1 ảnh riêng trong danh mục", () => {
    expect(Object.keys(NEWS_CATEGORY_IMAGE).sort()).toEqual(NEWS_CATEGORIES.map((c) => c.slug).sort());
    for (const key of Object.values(NEWS_CATEGORY_IMAGE)) expect(PUBLIC_IMAGES[key], key).toBeDefined();
    const keys = Object.values(NEWS_CATEGORY_IMAGE);
    expect(new Set(keys).size, "2 chuyên mục dùng chung 1 ảnh").toBe(keys.length);
  });

  it("đủ 23 khoa/viện/trung tâm của data/ntt/faculties.json; ≥ 15 khoa có ảnh RIÊNG, ≤ 8 dùng ảnh chung", () => {
    expect(Object.keys(FACULTY_IMAGE).sort()).toEqual(faculties.map((f) => f.slug).sort());
    const uses = new Map<string, number>();
    for (const key of Object.values(FACULTY_IMAGE)) {
      expect(PUBLIC_IMAGES[key], key).toBeDefined();
      uses.set(key, (uses.get(key) ?? 0) + 1);
    }
    const own = Object.values(FACULTY_IMAGE).filter((k) => uses.get(k) === 1 && (PUBLIC_IMAGES[k] as PublicImage).kind === "khoa");
    expect(own.length).toBeGreaterThanOrEqual(15);
    expect(faculties.length - own.length).toBeLessThanOrEqual(8);
    // trang Khoa/Viện hiện 23 thẻ cùng lúc → không ảnh nào lặp (ảnh dự phòng cũng phải khác nhau)
    expect(new Set(Object.values(FACULTY_IMAGE)).size).toBe(faculties.length);
  });

  it("8 khối ngành đều có ảnh", () => {
    expect(Object.keys(FIELD_GROUP_IMAGE).sort()).toEqual(FIELD_GROUPS.map((g) => g.id).sort());
    for (const key of Object.values(FIELD_GROUP_IMAGE)) expect(PUBLIC_IMAGES[key], key).toBeDefined();
    const keys = Object.values(FIELD_GROUP_IMAGE);
    expect(new Set(keys).size, "2 khối ngành dùng chung 1 ảnh").toBe(keys.length);
  });

  // review Gđ 16 #6 (CÓ CHỦ ĐÍCH 6 → 5): trang Đăng nhập không có ảnh (T16.05 cắt) → bỏ khóa thừa
  it("đủ 5 trang có dải ảnh đầu trang", () => {
    expect(Object.keys(PAGE_IMAGE).sort()).toEqual([...PAGE_IMAGE_KEYS].sort());
    expect(PAGE_IMAGE_KEYS).toHaveLength(5);
    for (const key of Object.values(PAGE_IMAGE)) expect(PUBLIC_IMAGES[key], key).toBeDefined();
  });

  it("5 ảnh slide trang chủ có trong danh mục (loại 'slide') — và ngược lại", () => {
    const slideFiles = entries.filter(([, v]) => v.kind === "slide").map(([, v]) => v.file);
    expect(slideFiles.sort()).toEqual(HERO_SLIDES.map((s) => s.image).sort());
  });

  it("không ảnh 'mồ côi': mọi mục trong danh mục đều được trang nào đó dùng", () => {
    const used = new Set<string>([
      ...Object.values(NEWS_CATEGORY_IMAGE),
      ...Object.values(FIELD_GROUP_IMAGE),
      ...Object.values(FACULTY_IMAGE),
      ...Object.values(PAGE_IMAGE),
      ...entries.filter(([, v]) => v.kind === "slide").map(([k]) => k),
    ]);
    for (const [key] of entries) expect(used.has(key), `${key} không được dùng ở đâu`).toBe(true);
  });

  it("tệp không trùng giữa các mục; đường dẫn đúng thư mục của loại", () => {
    expect(new Set(entries.map(([, v]) => v.file)).size).toBe(entries.length);
    for (const [key, v] of entries) {
      expect(Object.keys(LIMITS), key).toContain(v.kind);
      expect(v.file, key).toMatch(new RegExp(`^/images/${LIMITS[v.kind].dir}/[a-z0-9-]+\\.jpg$`));
    }
  });

  it("tệp tồn tại, là JPEG thật, cỡ (bề rộng + dung lượng) theo loại", () => {
    for (const [key, v] of entries) {
      const file = path.join(ROOT, "public", v.file);
      const limit = LIMITS[v.kind];
      expect(statSync(file).size / 1024, `${key} quá nặng`).toBeLessThanOrEqual(limit.maxKB);
      const buf = readFileSync(file);
      expect([...buf.subarray(0, 3)], key).toEqual([0xff, 0xd8, 0xff]);
      const { width } = jpegSize(buf);
      expect(width, `${key} rộng ${width}px`).toBeLessThanOrEqual(limit.maxWidth);
      expect(width, `${key} rộng ${width}px — quá nhỏ`).toBeGreaterThanOrEqual(limit.minWidth);
    }
  });

  it("không giữ metadata máy ảnh/GPS (EXIF) trong tệp", () => {
    for (const [key, v] of entries) {
      if (v.kind === "slide") continue; // tệp slide 24/11 đã bỏ EXIF lúc nén (TASKS) — không tạo lại
      const buf = readFileSync(path.join(ROOT, "public", v.file));
      expect(buf.includes(Buffer.from("Exif\0\0")), key).toBe(false);
    }
  });

  it("nguồn là tệp + trang của ntt.edu.vn (hoặc tên miền con), qua https", () => {
    const ntt = /^https:\/\/([a-z0-9-]+\.)*ntt\.edu\.vn\//;
    for (const [key, v] of entries) {
      expect(v.sourceUrl, key).toMatch(ntt);
      expect(v.sourceUrl, key).toMatch(/\.jpe?g$/i);
      expect(v.sourcePage, key).toMatch(ntt);
    }
  });

  it("mô tả ngắn (≤ 120 ký tự), không 'demo'; vị trí lấy nét 'x% y%'; vùng cắt hợp lệ", () => {
    for (const [key, v] of entries) {
      expect(v.alt.length, key).toBeGreaterThan(10);
      expect(v.alt.length, key).toBeLessThanOrEqual(120);
      expect(v.alt, key).not.toMatch(/demo|Lộ Trình/i);
      expect(v.position, key).toMatch(/^\d{1,3}% \d{1,3}%$/);
      if (v.crop) {
        for (const n of Object.values(v.crop)) expect(Number.isInteger(n) && n >= 0, key).toBe(true);
        expect(v.crop.width * v.crop.height, key).toBeGreaterThan(0);
      }
    }
  });
});

describe("PageHero (tĩnh)", () => {
  const src = readFileSync(path.join(ROOT, "src/components/features/public/page-hero.tsx"), "utf8");
  it("render đúng 1 h1; ảnh trang trí alt=\"\"; vùng tối dùng lớp .inverse", () => {
    expect(src.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(src).toMatch(/alt=""/);
    expect(src).toMatch(/\binverse\b/);
    expect(src).not.toMatch(/"use client"/);
  });
});
