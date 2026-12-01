import { expect, test, type Page } from "@playwright/test";
import { AUTH, assistantConsent, assistantReset, shot, waitForHydration, withoutConsent } from "./helpers";

/**
 * NÚT NỔI "Hỏi Trợ lý AI" + mini-chat (Gđ 10, P5) — AI giả. Quy tắc ẩn: banner cookie đang hiện · trang Trợ lý · dưới
 * `md` ở trang đăng ký (thanh "Tổng tín chỉ" dính đáy). Nút nằm NGOÀI `<main>` (không tính vào "1 nút chính").
 */

const STUDENT_PAGES = [
  "/sinh-vien",
  "/sinh-vien/dang-ky-hoc-phan",
  "/sinh-vien/thoi-khoa-bieu",
  "/sinh-vien/ket-qua",
  "/sinh-vien/chuong-trinh",
  "/sinh-vien/tai-khoan",
  "/sinh-vien/thong-bao-ca-nhan",
];

const fab = (page: Page) => page.getByRole("button", { name: "Hỏi Trợ lý AI" });

test.use({ storageState: AUTH.student });
test.beforeEach(() => assistantReset());

test("máy tính 1280 px: nút nổi ở 7 trang SV, ngoài <main>; ẩn ở trang Trợ lý", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  for (const path of STUDENT_PAGES) {
    await page.goto(path);
    await expect(fab(page), path).toBeVisible();
    await expect(page.locator("main [data-assistant-fab]"), path).toHaveCount(0);
  }
  await page.goto("/sinh-vien/tro-ly");
  await expect(page.getByRole("heading", { level: 1, name: "Trợ lý AI" })).toBeVisible();
  await expect(fab(page)).toHaveCount(0);
});

test("điện thoại 412 px: nút nổi trên bottom nav, không che; ẩn ở trang đăng ký", async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 915 });
  for (const path of STUDENT_PAGES) {
    await page.goto(path);
    if (path === "/sinh-vien/dang-ky-hoc-phan") {
      await expect(page.getByRole("region", { name: "Tổng tín chỉ" })).toBeVisible();
      await expect(fab(page), "va thanh Tổng tín chỉ").toBeHidden();
      continue;
    }
    await expect(fab(page), path).toBeVisible();
    const [b, n] = await Promise.all([fab(page).boundingBox(), page.getByRole("navigation", { name: "Điều hướng nhanh" }).boundingBox()]);
    expect(b!.y + b!.height, `${path}: nút nổi đè bottom nav`).toBeLessThanOrEqual(n!.y + 1);
    expect(b!.width, "chạm ≥ 44 px").toBeGreaterThanOrEqual(44);
  }
});

test.describe("banner cookie chưa quyết", () => {
  test.use({ storageState: withoutConsent(AUTH.student) });

  test("banner đang hiện → nút nổi ẩn; chọn xong → nút hiện", async ({ page }) => {
    await page.goto("/sinh-vien/ket-qua");
    const banner = page.getByRole("region", { name: "Ntt.site dùng cookie" });
    await expect(banner).toBeVisible();
    const accept = banner.getByRole("button", { name: "Chấp nhận tất cả" });
    // Đợi hydrate XONG rồi mới kết luận: trước hydrate nút nổi chưa render dù quy tắc ẩn có hay không (đột biến lọt lần 1)
    await waitForHydration(accept);
    await page.waitForTimeout(500);
    await expect(fab(page)).toHaveCount(0);
    await accept.click();
    await expect(fab(page)).toBeVisible();
  });
});

test("mini-chat: đồng ý (18+) → chip → 'Mở trang Trợ lý' mở đúng cuộc, không gửi lại", async ({ page }) => {
  const posts: string[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/api/tro-ly") && r.method() === "POST") posts.push(r.url());
  });
  await page.goto("/sinh-vien/ket-qua");
  await waitForHydration(fab(page));
  await fab(page).click();
  const sheet = page.getByRole("dialog", { name: "Trợ lý AI" });
  await expect(sheet.getByRole("heading", { name: "Trước khi bắt đầu" })).toBeVisible();
  await sheet.getByRole("checkbox", { name: "Tôi từ 18 tuổi trở lên" }).check();
  await sheet.getByRole("button", { name: "Đồng ý và bắt đầu" }).click();
  await sheet.getByRole("button", { name: "Đợt đăng ký đang mở tới khi nào?" }).click();
  const answer = sheet.locator('[data-role="assistant"]').last();
  await expect(answer).toHaveAttribute("data-status", "done", { timeout: 20_000 });
  await expect(answer).toContainText("đang mở");
  await shot(page, "g10-mini-chat", { fullPage: false });
  await sheet.getByRole("link", { name: "Mở trang Trợ lý" }).click();
  await expect(page).toHaveURL(/\/sinh-vien\/tro-ly\?c=[0-9a-f]{24}$/);
  await expect(sheet).toBeHidden();
  const chat = page.getByRole("region", { name: "Trò chuyện với Trợ lý AI" });
  await expect(chat.locator('[data-role="user"]').first()).toHaveText("Đợt đăng ký đang mở tới khi nào?");
  await expect(chat.locator('[data-role="assistant"]').last()).toHaveAttribute("data-status", "done");
  expect(posts, "mở trang không gửi lại câu hỏi").toHaveLength(1);
});

test("Esc đóng mini-chat → focus về nút nổi; bấm liên kết trong câu trả lời → Sheet đóng, sang trang", async ({ page }) => {
  assistantConsent();
  await page.goto("/sinh-vien/thoi-khoa-bieu");
  await waitForHydration(fab(page));
  await fab(page).click();
  const sheet = page.getByRole("dialog", { name: "Trợ lý AI" });
  await expect(sheet.getByRole("textbox", { name: "Câu hỏi cho Trợ lý AI" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(fab(page)).toBeFocused();

  await fab(page).click();
  await sheet.getByRole("button", { name: "Mình còn thiếu bao nhiêu tín chỉ để tốt nghiệp?" }).click();
  const answer = sheet.locator('[data-role="assistant"]').last();
  await expect(answer).toHaveAttribute("data-status", "done", { timeout: 20_000 });
  await answer.getByRole("link", { name: "bản đồ chương trình đào tạo" }).click();
  await expect(page).toHaveURL(/\/sinh-vien\/chuong-trinh$/);
  await expect(sheet).toBeHidden();
});

test.describe("không có nút nổi ngoài khu SV", () => {
  test("trang công khai", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await expect(fab(page)).toHaveCount(0);
  });
  for (const [role, path] of [
    ["lecturer", "/giang-vien"],
    ["admin", "/quan-tri"],
  ] as const) {
    test(`${role}`, async ({ browser }) => {
      const context = await browser.newContext({ storageState: AUTH[role] });
      try {
        const page = await context.newPage();
        await page.goto(path);
        await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
        await expect(fab(page)).toHaveCount(0);
      } finally {
        await context.close();
      }
    });
  }
});

// ─────────── Gđ 16 (T16.06) — rà khu sau đăng nhập: nút nổi KHÔNG che nút/nội dung cuối trang ───────────
const overlap = (a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }) =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));

for (const size of [
  { width: 1440, height: 900 },
  { width: 1024, height: 768 },
]) {
  test(`A1: ${size.width}px trang Đăng ký — nút nổi KHÔNG đè nút "Đăng ký" của thanh Tổng tín chỉ`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto("/sinh-vien/dang-ky-hoc-phan");
    const submit = page.getByRole("region", { name: "Tổng tín chỉ" }).getByRole("button", { name: /^Đăng ký/ });
    await expect(submit).toBeVisible();
    await expect(fab(page)).toBeVisible();
    for (const y of [0, 600, 100_000]) {
      await page.evaluate((top) => window.scrollTo(0, top), y);
      await page.waitForTimeout(150);
      const [f, s] = await Promise.all([fab(page).boundingBox(), submit.boundingBox()]);
      expect(overlap(f!, s!), `cuộn ${y}: nút nổi giao nút Đăng ký`).toBe(0);
    }
  });
}

for (const size of [
  { width: 1440, height: 900 },
  { width: 412, height: 915 },
]) {
  test(`A2: ${size.width}px — cuộn tới đáy, phần tử bấm được CUỐI cùng của main không bị nút nổi che`, async ({ page }) => {
    await page.setViewportSize(size);
    for (const path of STUDENT_PAGES) {
      await page.goto(path);
      if (!(await fab(page).isVisible())) continue;
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await page.waitForTimeout(200);
      const last = page.locator("main :is(a, button, input, select, textarea, summary)").filter({ visible: true }).last();
      const [f, l] = await Promise.all([fab(page).boundingBox(), last.boundingBox()]);
      expect(overlap(f!, l!), `${path}: nút nổi che phần tử cuối`).toBe(0);
    }
  });
}
