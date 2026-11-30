import { expect, test, type Page } from "@playwright/test";
import { CONSENT_KEY, THEME_KEY } from "@/lib/privacy/registry";
import { consentState, waitForHydration } from "./helpers";

/**
 * BỘ GIAO DIỆN SÁNG/TỐI TỰ VIẾT (Giai đoạn 9, T9.02 — thay next-themes).
 * Mặc định theo hệ điều hành; nhớ lựa chọn (`ntt.theme`) CHỈ khi được phép "Ghi nhớ tùy chọn"; không nhấp nháy khi tải;
 * KHÔNG BAO GIỜ ghi lại khóa khi tab khác xóa (lỗi của next-themes — red team #2).
 */

const html = (page: Page) => page.locator("html");
const keys = (page: Page) => page.evaluate(() => Object.keys(localStorage).sort());

async function toggle(page: Page) {
  const button = page.getByRole("button", { name: "Chuyển chế độ sáng/tối" }).first();
  await waitForHydration(button);
  await button.click();
}

test.describe("Giao diện — đã cho phép ghi nhớ tùy chọn", () => {
  test.use({ colorScheme: "light", storageState: consentState(true) });

  test("bấm tối → tải lại 2 lần vẫn tối; ntt.theme được lưu (red team #1)", async ({ page }) => {
    await page.goto("/");
    await expect(html(page)).toHaveClass(/\blight\b/);
    await toggle(page);
    await expect(html(page)).toHaveClass(/\bdark\b/);
    await expect(html(page)).toHaveCSS("color-scheme", "dark");
    expect(await page.evaluate((k) => localStorage.getItem(k), THEME_KEY)).toBe("dark");
    for (let i = 0; i < 2; i++) {
      await page.reload();
      await expect(html(page)).toHaveClass(/\bdark\b/);
    }
    // Bấm lại → sáng, vẫn lưu
    await toggle(page);
    await expect(html(page)).toHaveClass(/\blight\b/);
    expect(await page.evaluate((k) => localStorage.getItem(k), THEME_KEY)).toBe("light");
  });

  test("không nhấp nháy: chặn hết JS của ứng dụng → script đầu trang vẫn đặt class tối trước khi vẽ", async ({ page }) => {
    await page.goto("/");
    await page.evaluate((k) => localStorage.setItem(k, "dark"), THEME_KEY);
    // Không chunk nào của Next chạy (React không hydrate) → chỉ script nội tuyến trong <head> có thể đặt class
    await page.route("**/_next/static/**", (route) => (route.request().resourceType() === "script" ? route.abort() : route.continue()));
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(html(page)).toHaveClass(/\bdark\b/);
    await expect(html(page)).toHaveCSS("color-scheme", "dark");
  });

  test("hệ điều hành đổi khi đang theo hệ điều hành → giao diện đổi theo, không ghi khóa", async ({ page }) => {
    await page.goto("/");
    await waitForHydration(page.getByRole("button", { name: "Chuyển chế độ sáng/tối" }).first());
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(html(page)).toHaveClass(/\bdark\b/);
    await page.emulateMedia({ colorScheme: "light" });
    await expect(html(page)).toHaveClass(/\blight\b/);
    expect(await keys(page)).toEqual([CONSENT_KEY]);
  });

  test("2 tab: tab kia rút lại đồng ý (xóa ntt.theme) → tab này KHÔNG ghi lại, giữ giao diện đang hiện", async ({ context }) => {
    const a = await context.newPage();
    await a.goto("/");
    await toggle(a);
    await expect(html(a)).toHaveClass(/\bdark\b/);
    const b = await context.newPage();
    await b.goto("/");
    await expect(html(b)).toHaveClass(/\bdark\b/);
    await waitForHydration(b.getByRole("button", { name: "Chuyển chế độ sáng/tối" }).first());
    // Tab b rút lại giống store đồng ý (`setConsent(false)`): ghi bản ghi TRƯỚC, xóa khóa SAU
    await b.evaluate(
      ([consentKey, themeKey]) => {
        localStorage.setItem(consentKey, JSON.stringify({ v: 1, prefs: false, at: new Date().toISOString() }));
        localStorage.removeItem(themeKey);
      },
      [CONSENT_KEY, THEME_KEY] as const,
    );
    await a.waitForTimeout(1_000);
    expect(await keys(a)).toEqual([CONSENT_KEY]);
    expect(await keys(b)).toEqual([CONSENT_KEY]);
    await expect(html(a)).toHaveClass(/\bdark\b/);
  });
});

test.describe("Giao diện — chỉ dùng thiết yếu", () => {
  test.use({ colorScheme: "light", storageState: consentState(false) });

  test("bấm tối → đổi ngay nhưng KHÔNG lưu; tải lại → theo hệ điều hành (sáng)", async ({ page }) => {
    await page.goto("/");
    await toggle(page);
    await expect(html(page)).toHaveClass(/\bdark\b/);
    expect(await keys(page)).toEqual([CONSENT_KEY]);
    await page.reload();
    await expect(html(page)).toHaveClass(/\blight\b/);
    expect(await keys(page)).toEqual([CONSENT_KEY]);
  });

  test("ntt.theme có sẵn (vd. còn sót) KHÔNG được đọc khi chưa cho phép", async ({ page }) => {
    await page.goto("/");
    await page.evaluate((k) => localStorage.setItem(k, "dark"), THEME_KEY);
    await page.reload();
    await expect(html(page)).toHaveClass(/\blight\b/);
  });

  test("2 tab: tab 1 bấm tối, chờ 1 giây → tab 1 vẫn tối; cả 2 tab chỉ có ntt.consent", async ({ context }) => {
    const a = await context.newPage();
    const b = await context.newPage();
    await a.goto("/");
    await b.goto("/");
    await waitForHydration(b.getByRole("button", { name: "Chuyển chế độ sáng/tối" }).first());
    await toggle(a);
    await expect(html(a)).toHaveClass(/\bdark\b/);
    await a.waitForTimeout(1_000);
    await expect(html(a)).toHaveClass(/\bdark\b/);
    expect(await keys(a)).toEqual([CONSENT_KEY]);
    expect(await keys(b)).toEqual([CONSENT_KEY]);
  });
});
