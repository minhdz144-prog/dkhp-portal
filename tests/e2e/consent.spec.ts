import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { HINTS_KEY, HINTS_OFF_STATE, serializeHints } from "@/lib/guide/hints-storage";
import { CONSENT_KEY, THEME_KEY } from "@/lib/privacy/registry";
import { AUTH, consentState, EMPTY_STATE, waitForHydration, withConsent, withoutConsent, shot } from "./helpers";

/**
 * BANNER XIN PHÉP COOKIE + "CÀI ĐẶT COOKIE" (Giai đoạn 9, T9.03).
 * Mọi project mặc định "đã đồng ý" (playwright.config.ts) → spec này tự dựng ngữ cảnh CHƯA QUYẾT (`EMPTY_STATE`,
 * `withoutConsent(AUTH.x)`). Tệp AUTH chỉ đọc lúc chạy (fixture) — project `setup` tạo chúng trước.
 */

const banner = (page: Page) => page.getByRole("region", { name: "Ntt.site dùng cookie" });
const settings = (page: Page) => page.getByRole("dialog", { name: "Cài đặt cookie" });
const keys = (page: Page) => page.evaluate(() => Object.keys(localStorage).sort());
const themeButton = (page: Page) => page.getByRole("button", { name: "Chuyển chế độ sáng/tối" }).first();

/** Focus đang ở `<main>` ĐANG HIỆN (không rơi về `<body>`, không về `main` của trang cũ đang ẩn trong `<Activity>`). */
const focusOnVisibleMain = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement;
    return el?.tagName === "MAIN" && el.getClientRects().length > 0;
  });

async function readyBanner(page: Page) {
  const b = banner(page);
  await expect(b).toBeVisible();
  await waitForHydration(b.getByRole("button", { name: "Chỉ dùng thiết yếu" }));
  return b;
}

test.describe("Banner cookie — khách lần đầu", () => {
  test.use({ storageState: EMPTY_STATE, colorScheme: "light" });

  test("hiện ở đáy, 3 lựa chọn, 0 cookie, localStorage trống, không cướp focus, không lỗi console", async ({ page, context }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    await page.goto("/");
    const b = await readyBanner(page);
    await expect(b.getByRole("button", { name: "Chấp nhận tất cả" })).toBeVisible();
    await expect(b.getByRole("button", { name: "Tùy chỉnh" })).toBeVisible();
    await expect(b.getByRole("link", { name: "Quyền riêng tư & cookie" })).toHaveAttribute("href", "/quyen-rieng-tu");
    await expect(b).toContainText("trình duyệt này");
    expect(await context.cookies()).toEqual([]);
    expect(await keys(page)).toEqual([]);
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest("[data-cookie-banner]"))), "banner không được cướp focus").toBe(false);
    // Ngoài <main>; không nút chính nào trong banner (luật "1 nút chính" đo trong main)
    expect(await b.evaluate((el) => el.closest("main") === null)).toBe(true);
    await expect(b.locator('[data-slot="button"][data-variant="default"]')).toHaveCount(0);
    const box = (await b.boundingBox())!;
    const vh = page.viewportSize()!.height;
    expect(vh - (box.y + box.height), "banner sát đáy").toBeLessThan(40);
    expect(errors).toEqual([]);
    await shot(page, "g9-banner-may-tinh");
  });

  test("banner chừa chỗ: cuộn hết trang → hàng cuối chân trang KHÔNG bị banner che (WCAG 2.4.11); quyết xong → bỏ chỗ chừa", async ({ page }) => {
    await page.goto("/");
    const b = await readyBanner(page);
    const last = page.getByRole("contentinfo").getByRole("button", { name: "Cài đặt cookie" });
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(async () => {
      const lb = (await last.boundingBox())!;
      const bb = (await b.boundingBox())!;
      expect(lb.y + lb.height, "đáy nút ≤ đỉnh banner").toBeLessThanOrEqual(bb.y);
    }).toPass({ timeout: 5_000 });
    await b.getByRole("button", { name: "Chỉ dùng thiết yếu" }).click();
    await expect(b).toBeHidden();
    expect(await page.evaluate(() => document.body.style.paddingBottom)).toBe("");
  });

  test("'Chấp nhận tất cả' và 'Chỉ dùng thiết yếu' CÙNG kiểu nút (từ chối dễ như chấp nhận)", async ({ page }) => {
    await page.goto("/");
    const b = await readyBanner(page);
    const accept = await b.getByRole("button", { name: "Chấp nhận tất cả" }).getAttribute("data-variant");
    const essential = await b.getByRole("button", { name: "Chỉ dùng thiết yếu" }).getAttribute("data-variant");
    expect(accept).not.toBeNull();
    expect(essential).toBe(accept);
  });

  test("'Chỉ dùng thiết yếu' → banner ẩn, chỉ còn ntt.consent; tải lại không hỏi lại", async ({ page }) => {
    await page.goto("/");
    const b = await readyBanner(page);
    await b.getByRole("button", { name: "Chỉ dùng thiết yếu" }).click();
    await expect(b).toBeHidden();
    expect(await keys(page)).toEqual([CONSENT_KEY]);
    expect(JSON.parse((await page.evaluate((k) => localStorage.getItem(k), CONSENT_KEY))!)).toMatchObject({ v: 1, prefs: false });
    await page.reload();
    await waitForHydration(themeButton(page));
    await expect(banner(page)).toHaveCount(0);
  });

  test("'Chấp nhận tất cả' → banner ẩn; sáng/tối được nhớ như trước", async ({ page }) => {
    await page.goto("/");
    const b = await readyBanner(page);
    await b.getByRole("button", { name: "Chấp nhận tất cả" }).click();
    await expect(b).toBeHidden();
    await themeButton(page).click();
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    expect(await keys(page)).toEqual([CONSENT_KEY, THEME_KEY].sort());
    await page.reload();
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  });

  test("đổi tối khi CHƯA quyết rồi 'Chấp nhận tất cả' → lựa chọn đang dùng được nhớ", async ({ page }) => {
    await page.goto("/");
    const b = await readyBanner(page);
    await themeButton(page).click();
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    expect(await keys(page), "chưa quyết → chưa ghi gì").toEqual([]);
    await b.getByRole("button", { name: "Chấp nhận tất cả" }).click();
    await expect.poll(() => page.evaluate((k) => localStorage.getItem(k), THEME_KEY)).toBe("dark");
  });

  test("người dùng cũ (khóa 'theme' của next-themes = tối) chọn SÁNG rồi 'Chấp nhận' → giữ sáng; khóa cũ bị gỡ", async ({ page }) => {
    await page.goto("/");
    await page.evaluate(() => localStorage.setItem("theme", "dark"));
    await page.reload();
    const b = await readyBanner(page);
    await expect(page.locator("html"), "chưa quyết → không đọc khóa cũ").toHaveClass(/\blight\b/);
    await themeButton(page).click(); // → tối
    await themeButton(page).click(); // → sáng (chọn rõ ràng)
    await expect(page.locator("html")).toHaveClass(/\blight\b/);
    await b.getByRole("button", { name: "Chấp nhận tất cả" }).click();
    await expect.poll(() => page.evaluate((k) => localStorage.getItem(k), THEME_KEY)).toBe("light");
    await expect(page.locator("html")).toHaveClass(/\blight\b/);
    expect(await keys(page)).toEqual([CONSENT_KEY, THEME_KEY].sort());
  });

  test("'Tùy chỉnh' → hộp thoại: Thiết yếu bật + vô hiệu, Ghi nhớ TẮT (không tick sẵn); Lưu = chỉ thiết yếu", async ({ page }) => {
    await page.goto("/");
    const b = await readyBanner(page);
    await b.getByRole("button", { name: "Tùy chỉnh" }).click();
    const d = settings(page);
    await expect(d).toBeVisible();
    const essential = d.getByRole("switch", { name: "Thiết yếu — luôn bật" });
    await expect(essential).toBeChecked();
    await expect(essential).toBeDisabled();
    const prefs = d.getByRole("switch", { name: "Ghi nhớ tùy chọn" });
    await expect(prefs).not.toBeChecked();
    await expect(prefs, "focus ban đầu: công tắc duy nhất đổi được").toBeFocused();
    await shot(page, "g9-hop-cai-dat");
    await d.getByRole("button", { name: "Lưu lựa chọn" }).click();
    await expect(d).toBeHidden();
    await expect(page.getByText("Đã lưu lựa chọn cookie")).toBeVisible();
    await expect(b).toBeHidden();
    expect(await keys(page)).toEqual([CONSENT_KEY]);
    await expect
      .poll(() => focusOnVisibleMain(page), { message: "nút Tùy chỉnh đã biến mất → focus về main", timeout: 3_000 })
      .toBe(true);
  });

  test("'Tùy chỉnh' → bật Ghi nhớ (bấm vào chữ) → Lưu = chấp nhận", async ({ page }) => {
    await page.goto("/");
    const b = await readyBanner(page);
    await b.getByRole("button", { name: "Tùy chỉnh" }).click();
    const d = settings(page);
    await d.getByText("Ghi nhớ tùy chọn", { exact: true }).click();
    await expect(d.getByRole("switch", { name: "Ghi nhớ tùy chọn" })).toBeChecked();
    await d.getByRole("button", { name: "Lưu lựa chọn" }).click();
    expect(JSON.parse((await page.evaluate((k) => localStorage.getItem(k), CONSENT_KEY))!)).toMatchObject({ prefs: true });
  });

  test("bàn phím: Enter 'Chỉ dùng thiết yếu' → focus về main đang hiện (cả sau khi chuyển trang phía client)", async ({ page }) => {
    await page.goto("/");
    await readyBanner(page);
    // điều hướng phía client: trang chủ ẩn trong <Activity> → DOM có 2 <main>
    const loginLink = page.getByRole("banner").getByRole("link", { name: "Đăng nhập" }).first();
    await waitForHydration(loginLink);
    await loginLink.click();
    await expect(page.getByRole("heading", { level: 1, name: "Đăng nhập" })).toBeVisible();
    const b = await readyBanner(page);
    await b.getByRole("button", { name: "Chỉ dùng thiết yếu" }).focus();
    await page.keyboard.press("Enter");
    await expect(b).toBeHidden();
    expect(await focusOnVisibleMain(page)).toBe(true);
    expect(await page.evaluate(() => document.activeElement?.textContent?.includes("Đăng nhập") ?? false)).toBe(true);
  });

  test("2 tab: quyết ở tab 1 → banner tab 2 ẩn", async ({ context }) => {
    const a = await context.newPage();
    const b = await context.newPage();
    await a.goto("/");
    await b.goto("/");
    await readyBanner(b);
    await (await readyBanner(a)).getByRole("button", { name: "Chỉ dùng thiết yếu" }).click();
    await expect(banner(b)).toBeHidden();
  });

  test("tắt JavaScript → không banner, trang vẫn dùng được", async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false, storageState: EMPTY_STATE });
    try {
      const page = await context.newPage();
      await page.goto("/");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(banner(page)).toHaveCount(0);
    } finally {
      await context.close();
    }
  });
});

test.describe("Cài đặt cookie — rút lại / lối vào", () => {
  test.use({ storageState: consentState(true), colorScheme: "light" });

  test("chân trang: tắt Ghi nhớ → xóa ntt.theme + ntt.hints NGAY; giao diện giữ trong phiên; tải lại → theo hệ điều hành", async ({ page }) => {
    await page.goto("/");
    await waitForHydration(themeButton(page));
    await themeButton(page).click();
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    await page.evaluate(([k, v]) => localStorage.setItem(k, v), [HINTS_KEY, serializeHints(HINTS_OFF_STATE)] as const);
    expect(await keys(page)).toEqual([CONSENT_KEY, HINTS_KEY, THEME_KEY].sort());

    await page.getByRole("contentinfo").getByRole("button", { name: "Cài đặt cookie" }).click();
    const d = settings(page);
    const prefs = d.getByRole("switch", { name: "Ghi nhớ tùy chọn" });
    await expect(prefs).toBeChecked(); // = trạng thái hiện tại
    await prefs.click();
    await d.getByRole("button", { name: "Lưu lựa chọn" }).click();
    await expect(d).toBeHidden();
    expect(await keys(page)).toEqual([CONSENT_KEY]);
    await expect(page.locator("html")).toHaveClass(/\bdark\b/); // giữ trong phiên
    await page.reload();
    await expect(page.locator("html")).toHaveClass(/\blight\b/);
    await expect(banner(page)).toHaveCount(0); // đã quyết (chỉ thiết yếu) → không hỏi lại
  });

  test("Hủy → không đổi gì", async ({ page }) => {
    await page.goto("/");
    const open = page.getByRole("contentinfo").getByRole("button", { name: "Cài đặt cookie" });
    await waitForHydration(open);
    await open.click();
    const d = settings(page);
    await d.getByRole("switch", { name: "Ghi nhớ tùy chọn" }).click();
    await d.getByRole("button", { name: "Hủy" }).click();
    await expect(d).toBeHidden();
    expect(JSON.parse((await page.evaluate((k) => localStorage.getItem(k), CONSENT_KEY))!)).toMatchObject({ prefs: true });
    await expect(open).toBeFocused(); // focus về nút đã mở
  });
});

test.describe("Cài đặt cookie — khu vực sinh viên", () => {
  test("menu người dùng 'Cài đặt cookie' mở cùng hộp thoại", async ({ browser }) => {
    const context = await browser.newContext({ storageState: AUTH.student });
    try {
      const page = await context.newPage();
      await page.goto("/sinh-vien");
      const trigger = page.getByRole("button", { name: /^Tài khoản:/ });
      await waitForHydration(trigger);
      await trigger.click();
      await page.getByRole("menuitem", { name: "Cài đặt cookie" }).click();
      await expect(settings(page)).toBeVisible();
      const prefs = settings(page).getByRole("switch", { name: "Ghi nhớ tùy chọn" });
      await expect(prefs).toBeChecked();
      await page.waitForTimeout(500); // menu đóng xong (hiệu ứng ~100 ms) — không được giành focus về nút mở menu
      await expect(prefs).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(settings(page)).toBeHidden();
      await expect(trigger, "đóng → focus về nút mở menu").toBeFocused();
    } finally {
      await context.close();
    }
  });

  test("gợi ý MẶC ĐỊNH (chưa xem) + chỉ thiết yếu → trang đăng ký KHÔNG hiện gợi ý", async ({ browser }) => {
    const state = withConsent(AUTH.student, false);
    // bỏ trạng thái "tắt gợi ý" của auth.setup → nếu được render, gợi ý CHẮC CHẮN hiện (đích có ngay)
    const origins = state.origins.map((o) => ({ ...o, localStorage: o.localStorage.filter((x) => x.name !== HINTS_KEY) }));
    const context = await browser.newContext({ storageState: { cookies: state.cookies, origins } });
    try {
      const page = await context.newPage();
      await page.goto("/sinh-vien/dang-ky-hoc-phan");
      await waitForHydration(page.getByRole("searchbox", { name: "Tìm học phần" }));
      await page.waitForTimeout(3_000);
      await expect(page.getByRole("dialog", { name: "Gợi ý" })).toHaveCount(0);
      expect(await keys(page)).toEqual([CONSENT_KEY]);
    } finally {
      await context.close();
    }
  });

  test("/huong-dan khi chưa cho phép: thay 'Bật lại gợi ý' bằng giải thích + 'Cài đặt cookie'", async ({ browser }) => {
    const context = await browser.newContext({ storageState: consentState(false) });
    try {
      const page = await context.newPage();
      await page.goto("/huong-dan");
      const open = page.getByRole("main").getByRole("button", { name: "Cài đặt cookie" });
      await waitForHydration(open);
      await expect(page.getByRole("button", { name: "Bật lại gợi ý" })).toHaveCount(0);
      await expect(page.getByText(/Ghi nhớ tùy chọn/).first()).toBeVisible();
      await open.click();
      await expect(settings(page)).toBeVisible();
    } finally {
      await context.close();
    }
  });
});

test.describe("Banner cookie — điện thoại (412px)", () => {
  test.use({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });

  async function undecidedStudent(browser: import("@playwright/test").Browser): Promise<BrowserContext> {
    return browser.newContext({ storageState: withoutConsent(AUTH.student), viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });
  }

  test("SV chưa quyết ở /sinh-vien: banner nằm TRÊN menu dưới, không chồng", async ({ browser }) => {
    const context = await undecidedStudent(browser);
    try {
      const page = await context.newPage();
      await page.goto("/sinh-vien");
      const b = await readyBanner(page);
      const nav = page.getByRole("navigation", { name: "Điều hướng nhanh" });
      await expect(nav).toBeVisible();
      await expect(async () => {
        const bb = (await b.boundingBox())!;
        const nb = (await nav.boundingBox())!;
        expect(bb.y + bb.height, "đáy banner ≤ đỉnh menu dưới").toBeLessThanOrEqual(nb.y);
      }).toPass({ timeout: 5_000 });
      await shot(page, "g9-banner-dien-thoai");
    } finally {
      await context.close();
    }
  });

  test("từ /sinh-vien sang /huong-dan (phía client, cây SV ẩn trong Activity) → banner sát đáy (offset = 0)", async ({ browser }) => {
    const context = await undecidedStudent(browser);
    try {
      const page = await context.newPage();
      await page.goto("/sinh-vien");
      await readyBanner(page);
      const trigger = page.getByRole("button", { name: /^Tài khoản:/ });
      await waitForHydration(trigger);
      await trigger.click();
      await page.getByRole("menuitem", { name: "Hướng dẫn sử dụng" }).click();
      await expect(page).toHaveURL(/\/huong-dan/);
      const b = banner(page);
      await expect(async () => {
        const bb = (await b.boundingBox())!;
        expect(915 - (bb.y + bb.height), "banner sát đáy khi không có menu dưới").toBeLessThan(30);
      }).toPass({ timeout: 5_000 });
    } finally {
      await context.close();
    }
  });
});
