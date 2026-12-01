import { expect, test, type Locator } from "@playwright/test";
import { GUIDES } from "@/lib/guide";

/**
 * GIỚI THIỆU + VĂN BẢN (Gđ 16, T16.05) — Giới thiệu cho thấy CHÍNH phần mềm (ảnh màn hình thật, `alt` mô tả — ảnh mang
 * thông tin) thay 4 thẻ chữ + icon; mỗi tính năng 1 liên kết "Xem video" tới chức năng hướng dẫn có thật. Văn bản giữ danh
 * sách, thêm dải ảnh đầu trang.
 */
const loaded = (img: Locator) => img.evaluate((el) => (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth > 0);
const guideIds = new Set(GUIDES.map((g) => g.id));

test.describe("Giới thiệu Gđ 16", () => {
  test("4 tính năng có ảnh màn hình thật (alt mô tả, đã tải) + 'Xem video' trỏ chức năng hướng dẫn có thật", async ({ page }) => {
    await page.goto("/gioi-thieu");
    const features = page.locator("[data-feature]");
    await expect(features).toHaveCount(4);
    for (const f of await features.all()) {
      await f.scrollIntoViewIfNeeded();
      const img = f.locator("img");
      await expect(img).toHaveCount(1);
      expect((await img.getAttribute("alt"))?.length ?? 0, "ảnh màn hình phải có alt mô tả").toBeGreaterThan(20);
      await expect.poll(() => loaded(img)).toBe(true);
      const link = f.getByRole("link", { name: /Xem video/ });
      const href = (await link.getAttribute("href")) ?? "";
      expect(href).toMatch(/^\/huong-dan#[a-z0-9-]+$/);
      expect(guideIds.has(href.split("#")[1]!), href).toBe(true);
    }
    // giữ nguyên: câu "không phải trang chính thức" + vùng "Bên trong một lượt đăng ký" (guide.spec kiểm chi tiết)
    await expect(page.locator("main")).toContainText("không phải");
    await expect(page.getByRole("region", { name: "Bên trong một lượt đăng ký" })).toBeVisible();
  });
});

test.describe("Văn bản Gđ 16", () => {
  test("vẫn đủ 24 văn bản, mở bài gốc tab mới", async ({ page }) => {
    await page.goto("/van-ban-quy-dinh");
    const docs = page.locator('main section[id^="nhom-"] a[target="_blank"]');
    await expect(docs).toHaveCount(24);
  });
});
