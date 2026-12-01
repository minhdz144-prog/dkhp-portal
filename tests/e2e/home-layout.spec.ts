import { expect, test, type Page } from "@playwright/test";

/**
 * TRANG CHỦ BỐ CỤC LẠI (Gđ 16, T16.02) — góp ý GVHD 01/12 "rối, toàn chữ": trước đây 7 khối ngang hàng, tin tức hiện 3 lần
 * (Tin nổi bật · Tin mới · Theo chuyên mục). Giờ: slide → Lịch đăng ký → Tin tức (1 khối, có ảnh) → Xem nhanh cách dùng →
 * Tra cứu (thẻ có ảnh). Không tiêu đề tin nào lặp.
 */
async function loadedImages(page: Page, scope: string) {
  return page.locator(`${scope} img`).evaluateAll((imgs) =>
    imgs.map((img) => {
      const el = img as HTMLImageElement;
      const u = new URL(el.currentSrc || el.src, location.href);
      return { path: u.pathname === "/_next/image" ? (u.searchParams.get("url") ?? "") : u.pathname, loaded: el.complete && el.naturalWidth > 0 };
    }),
  );
}

async function scrollAll(page: Page) {
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += 500) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 60));
    }
  });
}

test.describe("trang chủ Gđ 16 (1440×900)", () => {
  test("không tiêu đề tin nào xuất hiện 2 lần", async ({ page }) => {
    await page.goto("/");
    const news = page.locator('main a[href^="/thong-bao/bai/"]');
    await expect(news.first()).toBeVisible();
    const titles = (await news.allTextContents()).map((t) => t.replace(/\s+/g, " ").trim());
    const dup = titles.filter((t, i) => titles.indexOf(t) !== i);
    expect(dup, "tin lặp trên trang chủ").toEqual([]);
    expect(titles.length).toBeGreaterThanOrEqual(5);
  });

  test("dưới slide đúng 4 khối h2 theo thứ tự", async ({ page }) => {
    await page.goto("/");
    const h2 = (await page.locator("main h2").allTextContents()).map((t) => t.replace(/\s+/g, " ").trim());
    expect(h2).toEqual(["Lịch đăng ký học phần", "Tin tức", "Xem nhanh cách dùng", "Tra cứu"]);
  });

  test("khối Tin tức có ảnh chuyên mục đã tải; liên kết 'Xem thông báo' vẫn ở đó", async ({ page }) => {
    await page.goto("/");
    const block = page.getByRole("region", { name: "Tin tức" });
    await block.scrollIntoViewIfNeeded();
    await expect(block.getByRole("link", { name: "Xem thông báo" })).toBeVisible();
    await expect
      .poll(async () => (await loadedImages(page, '[aria-labelledby="tin-tuc"]')).filter((i) => i.loaded && i.path.startsWith("/images/chuyen-muc/")).length)
      .toBeGreaterThanOrEqual(1);
  });

  test("3 thẻ Tra cứu mỗi thẻ 1 ảnh đã tải; vẫn 1 liên kết/thẻ + số đếm", async ({ page }) => {
    await page.goto("/");
    await scrollAll(page);
    const cards = page.getByRole("region", { name: "Tra cứu" }).getByRole("listitem");
    await expect(cards).toHaveCount(3);
    for (let i = 0; i < 3; i++) {
      const card = cards.nth(i);
      await expect(card.getByRole("link")).toHaveCount(1);
      await expect(card.locator("[data-count-up]")).toHaveCount(1);
      await expect.poll(() => card.locator("img").evaluate((el) => (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth > 0)).toBe(true);
    }
  });
});

test.describe("trang chủ Gđ 16 — điện thoại 375px", () => {
  test.use({ viewport: { width: 375, height: 812 } });
  test("không cuộn ngang; ảnh tin + Tra cứu tải được", async ({ page }) => {
    await page.goto("/");
    await scrollAll(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    await expect.poll(async () => (await loadedImages(page, "main")).filter((i) => !i.loaded && !i.path.startsWith("/images/trang-chu/")).map((i) => i.path)).toEqual([]);
  });
});
