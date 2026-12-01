import { expect, test, type Locator } from "@playwright/test";
import { FIELD_GROUPS } from "@/lib/fields-of-study";
import faculties from "../../data/ntt/faculties.json";

/**
 * CTĐT + KHOA/VIỆN BỐ CỤC LẠI (Gđ 16, T16.04) — trước: CTĐT là bảng 76 dòng cao 6.206px; Khoa/Viện 23 thẻ chỉ có tên + 1
 * icon giống hệt. Giờ: CTĐT = 2 thẻ CTĐT dạng cây (ảnh chụp chính phần mềm) + 8 ô khối ngành có ảnh + danh sách gọn theo
 * khối (≤ 3.800px, không bảng); Khoa/Viện = thẻ có ảnh từng khoa.
 */
const loaded = (img: Locator) => img.evaluate((el) => (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth > 0);

test.describe("CTĐT Gđ 16 (1440×900)", () => {
  test("cao ≤ 3.800px, không còn <table>", async ({ page }) => {
    await page.goto("/chuong-trinh-dao-tao");
    await expect(page.locator("[data-field-group]").first()).toBeVisible();
    await expect(page.locator("main table")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(3800);
  });

  test("8 ô khối ngành có ảnh đã tải, là liên kết neo; bấm CNTT → #khoi-cntt thấy Kỹ thuật phần mềm", async ({ page }) => {
    await page.goto("/chuong-trinh-dao-tao");
    const nav = page.getByRole("navigation", { name: "Khối ngành" });
    const tiles = nav.getByRole("link");
    await expect(tiles).toHaveCount(FIELD_GROUPS.length);
    for (const g of FIELD_GROUPS) {
      const tile = nav.getByRole("link", { name: new RegExp(g.name) });
      await expect(tile).toHaveAttribute("href", `#khoi-${g.id}`);
      await expect.poll(() => loaded(tile.locator("img"))).toBe(true);
    }
    await nav.getByRole("link", { name: /Máy tính – Công nghệ thông tin/ }).click();
    await expect(page).toHaveURL(/#khoi-cntt$/);
    const block = page.locator("#khoi-cntt");
    await expect(block.getByRole("heading", { level: 2 })).toContainText("Máy tính – Công nghệ thông tin");
    await expect(block.getByText("Kỹ thuật phần mềm", { exact: true })).toBeVisible();
  });

  test("CTĐT dạng cây: 2 thẻ có ảnh chụp phần mềm; chuyên ngành mở bằng bàn phím", async ({ page }) => {
    await page.goto("/chuong-trinh-dao-tao");
    const trees = page.getByRole("region", { name: "Xem CTĐT dạng cây" }).getByRole("listitem");
    await expect(trees).toHaveCount(2);
    for (const card of await trees.all()) {
      const img = card.locator("img");
      await expect(img).toHaveAttribute("alt", /Bản đồ tuyến/);
      await expect.poll(() => loaded(img)).toBe(true);
    }
    // chuyên ngành gói trong <details> (không JS) — Tab tới <summary> rồi Enter mở
    const details = page.locator("[data-field-group] details").first();
    await expect(details).not.toHaveAttribute("open", "");
    await details.locator("summary").focus();
    await page.keyboard.press("Enter");
    await expect(details).toHaveAttribute("open", "");
  });
});

test.describe("CTĐT Gđ 16 — tắt JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  test("đủ 8 khối + danh sách + neo khi không có JS", async ({ page }) => {
    await page.goto("/chuong-trinh-dao-tao");
    await expect(page.locator("[data-field-group]")).toHaveCount(FIELD_GROUPS.length);
    await expect(page.getByRole("navigation", { name: "Khối ngành" }).getByRole("link")).toHaveCount(FIELD_GROUPS.length);
    await expect(page.locator("#khoi-cntt").getByText("Kỹ thuật phần mềm", { exact: true })).toBeVisible();
  });
});

test.describe("Khoa/Viện Gđ 16 (1440×900)", () => {
  test("23 thẻ đều có ảnh đã tải; 23 liên kết Website đơn vị (tab mới); Khoa CNTT vẫn 2 liên kết ngành", async ({ page }) => {
    await page.goto("/khoa-vien");
    const cards = page.locator("[data-faculty]");
    await expect(cards).toHaveCount(faculties.length);
    for (const card of await cards.all()) {
      await card.scrollIntoViewIfNeeded();
      await expect.poll(() => loaded(card.locator("img"))).toBe(true);
      await expect(card.getByRole("heading", { level: 3 })).toHaveCount(1);
    }
    const sites = page.getByRole("link", { name: /Website đơn vị/ });
    await expect(sites).toHaveCount(faculties.length);
    for (const l of await sites.all()) await expect(l).toHaveAttribute("target", "_blank");
    const cntt = page.locator('[data-faculty="khoa-cong-nghe-thong-tin"]');
    await expect(cntt.locator('a[href^="/chuong-trinh-dao-tao/"]')).toHaveCount(2);
  });
});

test.describe("CTĐT + Khoa/Viện — 375px", () => {
  test.use({ viewport: { width: 375, height: 812 } });
  for (const path of ["/chuong-trinh-dao-tao", "/khoa-vien"]) {
    test(`${path}: không cuộn ngang`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    });
  }
});
