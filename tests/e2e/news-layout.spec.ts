import { expect, test, type Page } from "@playwright/test";
import { NEWS_CATEGORY_IMAGE, PAGE_IMAGE, PUBLIC_IMAGES } from "@/lib/public-images";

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

test.describe("Thông báo Gđ 16 — tắt JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  test("/thong-bao: dải đầu có h1 + ảnh đã tải (khung tĩnh, ngoài Suspense)", async ({ page }) => {
    await page.goto("/thong-bao");
    const hero = page.locator("[data-page-hero]");
    await expect(hero.getByRole("heading", { level: 1, name: "Thông báo đào tạo" })).toBeVisible();
    await expect.poll(async () => (await imgPath(page, "[data-page-hero] img"))[0]).toEqual({ path: PUBLIC_IMAGES[PAGE_IMAGE["thong-bao"]].file, loaded: true });
  });
});
