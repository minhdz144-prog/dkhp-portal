import { expect, test, type Page } from "@playwright/test";
import { NEWS_CATEGORIES } from "@/lib/news-categories";
import { IMAGE_KIND_LABEL, PUBLIC_IMAGES } from "@/lib/public-images";

/**
 * GHI NGUỒN ẢNH (Gđ 16, ADR G16-2) — mọi ảnh trường hiển thị ở trang công khai phải nằm trong danh mục `PUBLIC_IMAGES`,
 * và danh mục được liệt kê ĐỦ ở `/gioi-thieu#nguon-anh` (liên kết chân trang). Ảnh nội dung bài gốc của PĐT
 * (`/images/tin-tuc/`, nguồn = "Xem bài gốc") không thuộc danh mục.
 */
const CATALOG = Object.values(PUBLIC_IMAGES);
const FILES = new Set<string>(CATALOG.map((v) => v.file));

/** Mọi `<img>` trên trang: đường dẫn thật (giải mã `/_next/image?url=`) + đã tải chưa. */
async function pageImages(page: Page) {
  return page.locator("img").evaluateAll((imgs) =>
    imgs.map((img) => {
      const el = img as HTMLImageElement;
      const u = new URL(el.currentSrc || el.src, location.href);
      const path = u.pathname === "/_next/image" ? (u.searchParams.get("url") ?? "") : u.pathname;
      return { path, loaded: el.complete && el.naturalWidth > 0 };
    }),
  );
}

/** Cuộn hết trang cho ảnh `loading="lazy"` tải, rồi kiểm: ảnh /images/ (trừ tin-tuc) ∈ danh mục, không ảnh vỡ. */
async function expectCatalogImages(page: Page) {
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += 500) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 60));
    }
  });
  await expect
    .poll(async () => (await pageImages(page)).filter((i) => !i.loaded).map((i) => i.path), { message: "ảnh chưa tải/vỡ" })
    .toEqual([]);
  const schoolImages = (await pageImages(page)).map((i) => i.path).filter((p) => p.startsWith("/images/") && !p.startsWith("/images/tin-tuc/"));
  for (const p of schoolImages) expect(FILES.has(p), `${p} không có trong danh mục nguồn ảnh`).toBe(true);
  return schoolImages;
}

test.describe("Nguồn ảnh (Gđ 16)", () => {
  test("chân trang ghi nguồn ảnh + liên kết tới /gioi-thieu#nguon-anh", async ({ page }) => {
    await page.goto("/thong-bao");
    const footer = page.locator("footer");
    await expect(footer).toContainText("Ảnh: Trường ĐH Nguyễn Tất Thành");
    const link = footer.getByRole("link", { name: "Nguồn ảnh" });
    await expect(link).toHaveAttribute("href", "/gioi-thieu#nguon-anh");
    await link.click();
    await expect(page).toHaveURL(/\/gioi-thieu#nguon-anh$/);
    await expect(page.getByRole("heading", { name: "Nguồn ảnh" })).toBeVisible();
  });

  test("/gioi-thieu#nguon-anh liệt kê ĐỦ danh mục: mô tả + trang nguồn (tab mới), nhóm theo loại", async ({ page }) => {
    await page.goto("/gioi-thieu#nguon-anh");
    const section = page.locator("#nguon-anh");
    const items = section.locator("li[data-image]");
    await expect(items).toHaveCount(CATALOG.length);
    for (const img of CATALOG) {
      const item = section.locator(`li[data-image="${img.file}"]`);
      await expect(item, img.file).toContainText(img.alt);
      const src = item.getByRole("link", { name: /Trang nguồn/ });
      await expect(src).toHaveAttribute("href", img.sourcePage);
      await expect(src).toHaveAttribute("target", "_blank");
    }
    for (const label of new Set(CATALOG.map((v) => IMAGE_KIND_LABEL[v.kind]))) {
      await expect(section.getByRole("heading", { name: label })).toBeVisible();
    }
    await expect(section).toContainText("đồng ý của giảng viên hướng dẫn");
  });

  test("trang chủ: ảnh trường hiển thị đều có trong danh mục, không ảnh vỡ", async ({ page }) => {
    await page.goto("/");
    const shown = await expectCatalogImages(page);
    expect(shown.length).toBeGreaterThan(0);
  });
});

// T16.07: đủ trang công khai — mọi ảnh /images/ (trừ ảnh nội dung bài gốc /images/tin-tuc/) ∈ danh mục, không ảnh vỡ
const PUBLIC_PAGES = [
  "/",
  "/thong-bao",
  ...NEWS_CATEGORIES.map((c) => `/thong-bao/${c.slug}`),
  "/thong-bao/bai/thong-bao-ve-lich-lam-viec-phong-quan-ly-dao-tao-ngay-29-10-2026",
  "/chuong-trinh-dao-tao",
  "/khoa-vien",
  "/van-ban-quy-dinh",
  "/gioi-thieu",
  "/dang-nhap",
];

test.describe("Nguồn ảnh — đủ trang công khai (T16.07)", () => {
  for (const path of PUBLIC_PAGES) {
    test(`${path}: ảnh trường ∈ danh mục, không ảnh vỡ`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
      await expectCatalogImages(page);
    });
  }
});
