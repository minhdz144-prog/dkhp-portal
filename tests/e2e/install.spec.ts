import { expect, test, type Page } from "@playwright/test";
import { AUTH, shot } from "./helpers";

/**
 * ICON RIÊNG + CÀI NHƯ ỨNG DỤNG (T11.01): manifest + icon phục vụ thật, có ở mọi trang, KHÔNG service worker (không hứa
 * dùng ngoại tuyến), CSP `default-src 'self'` không bị nới.
 */

const ICONS = ["/brand/icon-192.png", "/brand/icon-512.png", "/brand/icon-maskable-512.png"];

function watchCsp(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (/content security policy|manifest/i.test(m.text())) errors.push(m.text().slice(0, 200));
  });
  return errors;
}

async function expectInstallable(page: Page) {
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", /^\/manifest\.webmanifest/);
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#0f766e");
  await expect(page.locator('link[rel="icon"][type="image/svg+xml"]')).toHaveAttribute("href", /^\/icon\.svg/);
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute("href", /^\/apple-icon/);
}

test.describe("Icon + manifest", () => {
  test("manifest đúng kiểu nội dung, mọi icon trả ảnh PNG thật", async ({ request }) => {
    const res = await request.get("/manifest.webmanifest");
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("application/manifest+json");
    const m = (await res.json()) as { name: string; lang: string; display: string; icons: { src: string }[] };
    expect(m).toMatchObject({ name: "Ntt.site", lang: "vi", display: "standalone", start_url: "/" });
    expect(m.icons.map((i) => i.src).sort()).toEqual([...ICONS].sort());
    for (const src of ICONS) {
      const icon = await request.get(src);
      expect(icon.status(), src).toBe(200);
      expect(icon.headers()["content-type"], src).toBe("image/png");
    }
    const favicon = await request.get("/favicon.ico");
    expect(favicon.status()).toBe(200);
    // 5 SVG mẫu của create-next-app không còn phục vụ
    for (const old of ["/next.svg", "/vercel.svg", "/globe.svg", "/file.svg", "/window.svg"]) {
      expect((await request.get(old)).status(), old).toBe(404);
    }
  });

  test("trang chủ + đăng nhập: có liên kết manifest / icon, không service worker, không lỗi CSP", async ({ page }) => {
    const errors = watchCsp(page);
    for (const path of ["/", "/dang-nhap", "/dieu-khoan"]) {
      await page.goto(path);
      await expectInstallable(page);
      expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length), path).toBe(0);
    }
    expect(errors).toEqual([]);
  });

  test.describe("khu vực sinh viên", () => {
    test.use({ storageState: AUTH.student });
    test("có liên kết manifest / icon", async ({ page }) => {
      await page.goto("/sinh-vien");
      await expectInstallable(page);
    });
  });
});

test.describe("Điều khoản + mục lục chính sách", () => {
  test("liên kết 'Điều khoản' ở chân trang công khai + dưới form đăng nhập", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("contentinfo").getByRole("link", { name: "Điều khoản", exact: true })).toHaveAttribute("href", "/dieu-khoan");
    await page.goto("/dang-nhap");
    await expect(page.getByRole("main").getByRole("link", { name: "Điều khoản", exact: true })).toHaveAttribute("href", "/dieu-khoan");
  });

  for (const path of ["/dieu-khoan", "/quyen-rieng-tu"]) {
    test(`${path}: mục lục trỏ đúng id có thật, bấm tới đúng mục`, async ({ page }) => {
      await page.goto(path);
      const toc = page.getByRole("navigation", { name: "Mục lục" });
      const links = toc.getByRole("link");
      const headings = page.getByRole("main").locator("h2[id]");
      // đủ và đúng thứ tự: mỗi mục h2 của trang có 1 dòng, chữ trùng tiêu đề
      expect(await links.allTextContents()).toEqual(await headings.allTextContents());
      for (const href of await links.evaluateAll((els) => els.map((e) => e.getAttribute("href") ?? ""))) {
        expect(href).toMatch(/^#[a-z0-9-]+$/);
        await expect(page.locator(`h2${href}`), href).toHaveCount(1);
      }
      const last = links.last();
      const target = (await last.getAttribute("href"))!;
      await last.click();
      await expect(page).toHaveURL(new RegExp(`${target}$`));
      await expect(page.locator(target)).toBeInViewport();
    });
  }

  test("/dieu-khoan: cổng độc lập, trợ lý có thể sai, không đẩy về Phòng Đào tạo của trường, không tuyên bố pháp lý", async ({ page }) => {
    await page.goto("/dieu-khoan");
    const main = page.getByRole("main");
    await expect(page.getByRole("heading", { level: 1, name: "Điều khoản sử dụng" })).toBeVisible();
    await expect(main.getByText(/cổng độc lập, không phải trang chính thức của Trường ĐH Nguyễn Tất Thành/i).first()).toBeVisible();
    await expect(main.getByText(/người đã cấp tài khoản Ntt\.site/i).first()).toBeVisible();
    await expect(main.getByText(/có thể trả lời sai/i).first()).toBeVisible();
    await expect(main.getByText(/tuân thủ/i)).toHaveCount(0);
    await expect(main.getByText(/liên hệ Phòng (Quản lý )?Đào tạo/i)).toHaveCount(0);
    await shot(page, "g11-dieu-khoan");
  });

  test("/dieu-khoan đọc được khi tắt JavaScript (trang tĩnh)", async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    try {
      const page = await context.newPage();
      await page.goto("/dieu-khoan");
      await expect(page.getByRole("heading", { level: 1, name: "Điều khoản sử dụng" })).toBeVisible();
      await expect(page.getByRole("navigation", { name: "Mục lục" })).toBeVisible();
    } finally {
      await context.close();
    }
  });
});
