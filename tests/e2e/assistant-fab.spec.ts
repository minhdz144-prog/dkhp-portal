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
