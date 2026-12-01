import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { GUIDES } from "@/lib/guide";
import { HERO_INTERVAL_MS, HERO_SLIDES } from "@/lib/home-hero";

/**
 * Khối đầu trang chủ — slide 5 ảnh (Minh chọn 24/11, kiểu EduTalk). Canh DỮ LIỆU slide; hành vi (tự chuyển, Tạm dừng,
 * giảm chuyển động, tắt JS) do E2E `home-hero.spec.ts` canh.
 */
const ROOT = path.resolve(__dirname, "../..");

describe("dữ liệu slide trang chủ", () => {
  it("đúng 5 slide, slide đầu là 'Đăng ký học phần tại NTTU'", () => {
    expect(HERO_SLIDES).toHaveLength(5);
    expect(HERO_SLIDES[0].title).toBe("Đăng ký học phần tại NTTU");
  });

  it("id, tiêu đề, liên kết, ảnh không trùng nhau", () => {
    for (const key of ["id", "title", "image"] as const) {
      expect(new Set(HERO_SLIDES.map((s) => s[key])).size, key).toBe(HERO_SLIDES.length);
    }
    expect(new Set(HERO_SLIDES.map((s) => s.cta.href)).size).toBe(HERO_SLIDES.length);
    expect(new Set(HERO_SLIDES.map((s) => s.cta.label)).size).toBe(HERO_SLIDES.length);
  });

  it("liên kết là đường dẫn NỘI BỘ; neo #… của /huong-dan trỏ đúng chức năng có thật", () => {
    const guideIds = new Set(GUIDES.map((g) => g.id));
    for (const { cta } of HERO_SLIDES) {
      expect(cta.href).toMatch(/^\/[a-z0-9/-]*(#[a-z0-9-]+)?$/);
      const [pathname, hash] = cta.href.split("#");
      if (hash) {
        expect(pathname).toBe("/huong-dan");
        expect(guideIds.has(hash), `#${hash} không phải chức năng hướng dẫn`).toBe(true);
      }
    }
  });

  // "Xem thông báo" là liên kết của khối "Tin tức" — E2E tìm theo tên đó (trùng tên → strict mode vỡ khi slide 5 đang hiện).
  // Gđ 16: "Tất cả thông báo" (khối "Theo chuyên mục") đã bỏ khỏi trang chủ → bỏ khỏi danh sách
  it("nút của slide không trùng tên các liên kết E2E đang dựa vào trên trang chủ", () => {
    for (const { cta } of HERO_SLIDES) expect(["Xem thông báo", "Xem hướng dẫn đầy đủ"]).not.toContain(cta.label);
  });

  // Tiêu đề ≤ 2 dòng ở mọi khổ (khung chữ giữ chiều cao 2 dòng → đổi slide không xô nội dung bên dưới)
  it("tiêu đề ngắn (≤ 28 ký tự), câu phụ ≤ 120 ký tự, không có chữ 'demo'", () => {
    for (const s of HERO_SLIDES) {
      expect(s.title.length, s.title).toBeLessThanOrEqual(28);
      expect(s.text.length, s.text).toBeLessThanOrEqual(120);
      expect(`${s.title} ${s.text} ${s.cta.label}`).not.toMatch(/demo|Lộ Trình/i);
    }
  });

  it("ảnh nằm trong public/images/trang-chu, là JPEG thật, ≤ 250 KB", () => {
    for (const { image } of HERO_SLIDES) {
      expect(image).toMatch(/^\/images\/trang-chu\/[a-z0-9-]+\.jpg$/);
      const file = path.join(ROOT, "public", image);
      expect(statSync(file).size, image).toBeLessThanOrEqual(250 * 1024);
      expect([...readFileSync(file).subarray(0, 3)], image).toEqual([0xff, 0xd8, 0xff]);
    }
  });

  it("vị trí lấy nét ảnh là 'x% y%'", () => {
    for (const s of HERO_SLIDES) expect(s.position).toMatch(/^\d{1,3}% \d{1,3}%$/);
  });

  // WCAG 2.2.2: nội dung tự chuyển phải dừng được (nút Tạm dừng — E2E); khoảng chuyển đủ để đọc hết câu phụ
  it("tự chuyển mỗi 5–8 giây", () => {
    expect(HERO_INTERVAL_MS).toBeGreaterThanOrEqual(5000);
    expect(HERO_INTERVAL_MS).toBeLessThanOrEqual(8000);
  });
});
