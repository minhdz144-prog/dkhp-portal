import { expect, test, type Page } from "@playwright/test";
import { NEWS_CATEGORY_IMAGE, PAGE_IMAGE, PUBLIC_IMAGES } from "@/lib/public-images";
import news from "../../data/ntt/news.json";

/**
 * THÔNG BÁO BỐ CỤC LẠI (Gđ 16, T16.03) — trước: cột ảnh bên phải lẫn lộn bìa chữ "Văn bản số …" / ảnh scan / mã QR.
 * Giờ: dải ảnh đầu trang theo chuyên mục, danh sách = hàng đồng đều (ô ngày + nhãn chuyên mục, KHÔNG ảnh từng tin — ADR
 * G16-5), trang chi tiết có ảnh bìa chuyên mục; ảnh scan của PĐT chỉ còn trong nội dung bài.
 */
const imgPath = (page: Page, selector: string) =>
  page.locator(selector).evaluateAll((imgs) =>
    imgs.map((el) => {
      const img = el as HTMLImageElement;
      const u = new URL(img.currentSrc || img.src, location.href);
      return { path: u.pathname === "/_next/image" ? (u.searchParams.get("url") ?? "") : u.pathname, loaded: img.complete && img.naturalWidth > 0 };
    }),
  );

test.describe("Thông báo Gđ 16", () => {
  test("/thong-bao: không còn bìa chữ 'Văn bản số'; mỗi hàng tin có ô ngày, KHÔNG ảnh", async ({ page }) => {
    await page.goto("/thong-bao");
    const rows = page.locator("[data-news-row]");
    await expect(rows.first()).toBeVisible();
    expect(await rows.count()).toBeGreaterThanOrEqual(10);
    await expect(page.locator("main")).not.toContainText("Văn bản số");
    for (const row of await rows.all()) {
      await expect(row.locator("time[datetime]")).toHaveCount(1);
      await expect(row.locator("img")).toHaveCount(0);
    }
  });

  test("ảnh dải đầu khác nhau theo chuyên mục", async ({ page }) => {
    const paths: string[] = [];
    for (const slug of ["hoc-phi", "tot-nghiep"] as const) {
      await page.goto(`/thong-bao/${slug}`);
      await expect.poll(async () => (await imgPath(page, "[data-page-hero] img"))[0]).toEqual({ path: PUBLIC_IMAGES[NEWS_CATEGORY_IMAGE[slug]].file, loaded: true });
      paths.push((await imgPath(page, "[data-page-hero] img"))[0]!.path);
    }
    expect(paths[0]).not.toBe(paths[1]);
  });

  test("chi tiết tin: ảnh bìa chuyên mục + 'Xem bài gốc' tab mới; bài có scan vẫn hiện scan trong bài", async ({ page }) => {
    await page.goto("/thong-bao/bai/thong-bao-ve-viec-nhac-nho-sinh-vien-dong-hoc-phi-hoc-ky-1-nam-hoc-2023-2024");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect.poll(async () => imgPath(page, "[data-news-cover] img")).toEqual([{ path: PUBLIC_IMAGES[NEWS_CATEGORY_IMAGE["hoc-phi"]].file, loaded: true }]);
    await expect(page.getByRole("link", { name: /Xem bài gốc/ })).toHaveAttribute("target", "_blank");

    await page.goto("/thong-bao/bai/thong-bao-ve-lich-lam-viec-phong-quan-ly-dao-tao-ngay-29-10-2026");
    await expect.poll(async () => (await imgPath(page, "main img")).filter((i) => i.path.startsWith("/images/tin-tuc/thong-bao-ve-lich-lam-viec") && i.loaded).length).toBeGreaterThanOrEqual(1);
    await expect.poll(async () => (await imgPath(page, "[data-news-cover] img"))[0]?.path).toBe(PUBLIC_IMAGES[NEWS_CATEGORY_IMAGE["dao-tao"]].file);
  });

  test("trang hệ thống thiết kế không còn mẫu bìa chữ 'Văn bản số'", async ({ page }) => {
    await page.goto("/he-thong-thiet-ke");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator("body")).not.toContainText("Văn bản số");
  });
});

/**
 * SỬA 02/12 (Minh chụp trên iPhone): chi tiết tin bị TRÀN NGANG → Safari thu nhỏ cả trang, header/footer chỉ rộng bằng màn hình
 * nên lộ "khoảng đen" bên phải. Gốc: lưới 1 cột trên điện thoại là cột `auto` → giãn theo chữ KHÔNG NGẮT ĐƯỢC dài nhất (tên tệp
 * đính kèm "2026.08.03_232_TB-NTT_KHĐT_…pdf", đường link, chuỗi `&nbsp;` của bài gốc). Kiểm MỌI bài ở 320px (WCAG 1.4.10 Reflow)
 * vì nội dung lấy từ trang trường — bài mới crawl về cũng phải qua.
 */
test.describe("Chi tiết tin trên điện thoại 320px — không tràn ngang", () => {
  test.use({ viewport: { width: 320, height: 720 }, isMobile: true, hasTouch: true });

  test(`cả ${news.length} bài: không cuộn ngang; tên tệp đính kèm dài xuống dòng trong khung`, async ({ page }) => {
    test.setTimeout(240_000);
    const bad: string[] = [];
    for (const n of news) {
      await page.goto(`/thong-bao/bai/${n.slug}`);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (overflow > 0) bad.push(`${n.slug}: tràn ${overflow}px`);
    }
    expect(bad, "bài bị tràn ngang ở 320px").toEqual([]);

    // Bài có tên tệp dài nhất: link tệp nằm gọn trong khung bài, biểu tượng "mở tab mới" không bị đẩy ra ngoài
    await page.goto("/thong-bao/bai/thong-bao-ve-thoi-gian-hoc-va-dang-ky-hoc-phan-hoc-ky-1-nam-hoc-2026-2027-doi-voi-tan-sinh-vien-khoa-2026");
    const file = page.getByRole("region", { name: "Tệp đính kèm (trang gốc)" }).getByRole("link").first();
    const box = await file.boundingBox();
    const icon = await file.locator("svg").boundingBox();
    expect((box?.x ?? 0) + (box?.width ?? 999)).toBeLessThanOrEqual(320 - 16 + 1);
    expect((icon?.x ?? 0) + (icon?.width ?? 999)).toBeLessThanOrEqual(320 - 16 + 1);
  });
});

test.describe("Thông báo Gđ 16 — tắt JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  test("/thong-bao: dải đầu có h1 + ảnh đã tải (khung tĩnh, ngoài Suspense)", async ({ page }) => {
    await page.goto("/thong-bao");
    const hero = page.locator("[data-page-hero]");
    await expect(hero.getByRole("heading", { level: 1, name: "Thông báo đào tạo" })).toBeVisible();
    await expect.poll(async () => (await imgPath(page, "[data-page-hero] img"))[0]).toEqual({ path: PUBLIC_IMAGES[PAGE_IMAGE["thong-bao"]].file, loaded: true });
  });
});
