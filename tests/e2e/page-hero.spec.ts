import { expect, test, type Locator, type Page } from "@playwright/test";
import { NEWS_CATEGORY_IMAGE, PAGE_IMAGE, PUBLIC_IMAGES } from "@/lib/public-images";

/**
 * DẢI ẢNH ĐẦU TRANG CÔNG KHAI (Gđ 16 — `PageHero`). Mỗi trang: 1 h1 nằm TRONG dải, ảnh đúng khóa danh mục đã tải; chữ không
 * bao giờ đè phần ảnh đã hiện rõ (cách đo của home-hero.spec); điện thoại: ảnh trên, chữ dưới, không cuộn ngang.
 * Trang mới gắn PageHero → thêm vào HERO_PAGES.
 */
const HERO_PAGES: { path: string; title: RegExp; image: string }[] = [
  { path: "/thong-bao", title: /Thông báo đào tạo/, image: PUBLIC_IMAGES[PAGE_IMAGE["thong-bao"]].file },
  { path: "/thong-bao/hoc-phi", title: /Học phí/, image: PUBLIC_IMAGES[NEWS_CATEGORY_IMAGE["hoc-phi"]].file },
  { path: "/thong-bao/tot-nghiep", title: /Tốt nghiệp/, image: PUBLIC_IMAGES[NEWS_CATEGORY_IMAGE["tot-nghiep"]].file },
  { path: "/chuong-trinh-dao-tao", title: /Chương trình đào tạo/, image: PUBLIC_IMAGES[PAGE_IMAGE.ctdt].file },
  { path: "/khoa-vien", title: /Khoa, viện, trung tâm/, image: PUBLIC_IMAGES[PAGE_IMAGE["khoa-vien"]].file },
  { path: "/van-ban-quy-dinh", title: /Văn bản, quy định/, image: PUBLIC_IMAGES[PAGE_IMAGE["van-ban"]].file },
  { path: "/gioi-thieu", title: /Giới thiệu Ntt\.site/, image: PUBLIC_IMAGES[PAGE_IMAGE["gioi-thieu"]].file },
];

async function heroImage(hero: Locator) {
  return hero.locator("img").evaluate((el) => {
    const img = el as HTMLImageElement;
    const u = new URL(img.currentSrc || img.src, location.href);
    return { path: u.pathname === "/_next/image" ? (u.searchParams.get("url") ?? "") : u.pathname, loaded: img.complete && img.naturalWidth > 0 };
  });
}

const textRight = (l: Locator) =>
  l.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return Math.max(...[...range.getClientRects()].map((r) => r.right));
  });

async function openHero(page: Page, path: string) {
  await page.goto(path);
  const hero = page.locator("[data-page-hero]");
  await expect(hero.getByRole("heading", { level: 1 })).toBeVisible();
  return hero;
}

test.describe("PageHero — dải ảnh đầu trang (1440×900)", () => {
  for (const p of HERO_PAGES) {
    test(`${p.path}: 1 h1 trong dải + ảnh đúng danh mục đã tải`, async ({ page }) => {
      const hero = await openHero(page, p.path);
      await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
      await expect(hero.getByRole("heading", { level: 1 })).toHaveText(p.title);
      await expect.poll(() => heroImage(hero)).toEqual({ path: p.image, loaded: true });
    });
  }

  test("chữ không nằm trên phần ảnh đã hiện rõ — 1024 / 1280 / 1440 / 1920px", async ({ page }) => {
    for (const p of HERO_PAGES) {
      const hero = await openHero(page, p.path);
      for (const width of [1024, 1280, 1440, 1920]) {
        await page.setViewportSize({ width, height: 900 });
        const photo = hero.locator("[data-hero-photo]");
        const box = (await photo.boundingBox())!;
        const fade = await photo.evaluate((el) => parseFloat(getComputedStyle(el).getPropertyValue("--hero-fade-start")) / 100);
        expect(fade, "thiếu --hero-fade-start").toBeGreaterThan(0);
        const limit = box.x + fade * box.width;
        for (const el of await hero.locator("[data-hero-text] :is(h1, p)").all()) {
          expect(await textRight(el), `${p.path} · ${width}px`).toBeLessThanOrEqual(limit + 1);
        }
      }
      await page.setViewportSize({ width: 1440, height: 900 });
    }
  });
});

test.describe("PageHero — điện thoại 375px", () => {
  test.use({ viewport: { width: 375, height: 812 } });
  for (const p of HERO_PAGES) {
    test(`${p.path}: ảnh trên chữ, không cuộn ngang`, async ({ page }) => {
      const hero = await openHero(page, p.path);
      const photo = (await hero.locator("[data-hero-photo]").boundingBox())!;
      const h1 = (await hero.getByRole("heading", { level: 1 }).boundingBox())!;
      expect(photo.y + photo.height, "ảnh nằm trên chữ").toBeLessThanOrEqual(h1.y + 1);
      expect(photo.width).toBeGreaterThanOrEqual(370);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    });
  }
});
