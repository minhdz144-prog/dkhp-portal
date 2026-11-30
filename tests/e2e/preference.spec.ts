import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { testkit } from "../../scripts/lib/testkit";
import { AUTH, shot, waitForHydration } from "./helpers";

/**
 * NGUYỆN VỌNG — phía SV (Gđ 12, T12.03). Kịch bản `testkit preference-demo --state open --tag e2e` tạo đợt đang mở cho khóa
 * 2024 ngành KTPM (gồm SV demo 2451010001, KHÔNG sinh sẵn nguyện vọng cho SV demo) + dời đợt trực tiếp trùng đối tượng
 * (thế giới đóng); `preference-undo` trả lại mọi thứ. Chạy TUẦN TỰ: các ca nối tiếp nhau trên cùng 1 đợt.
 */

const URL = "/sinh-vien/nguyen-vong";
const PRIMARY = 'main [data-slot="button"][data-variant="default"]';

test.describe.configure({ mode: "serial" });
test.use({ storageState: AUTH.student });

test.beforeAll(() => {
  testkit("preference-undo", "--tag", "e2e");
  testkit("preference-demo", "--state", "open", "--tag", "e2e");
});
test.afterAll(() => {
  testkit("preference-undo", "--tag", "e2e");
});

async function openBuilder(page: Page) {
  await page.goto(URL);
  await expect(page.getByRole("heading", { level: 1, name: "Nguyện vọng đăng ký" })).toBeVisible();
  const add = page.getByRole("button", { name: "Thêm SE3005 vào nguyện vọng" });
  await waitForHydration(add);
  return add;
}

const wishCodes = (page: Page) =>
  page.getByRole("region", { name: "Nguyện vọng của bạn" }).getByRole("listitem").locator("p.text-sm.font-medium .font-mono").allTextContents();

const shortReceipt = (page: Page) => page.getByLabel(/^Mã biên nhận [0-9a-f]{12}$/).textContent();

test("lưu nguyện vọng: thêm 3 HP → đổi thứ tự bằng bàn phím → chấp nhận 1 lớp → sở thích → biên nhận + tệp + xem trước", async ({ page }) => {
  await openBuilder(page);
  await expect(page.getByRole("heading", { name: /\[E2E\] Đợt nguyện vọng/ })).toBeVisible();
  await expect(page.locator(PRIMARY)).toHaveCount(1); // 1 nút chính: "Lưu nguyện vọng"

  for (const code of ["SE3005", "SE3007", "SE3008"]) await page.getByRole("button", { name: `Thêm ${code} vào nguyện vọng` }).click();
  await expect.poll(() => wishCodes(page)).toEqual(["SE3005", "SE3007", "SE3008"]);
  await expect(page.getByRole("button", { name: "Thêm SE3005 vào nguyện vọng" })).toBeDisabled(); // không thêm trùng

  // Bàn phím: SE3008 lên 2 bậc — focus GIỮ trên nút vừa bấm dù mục đổi chỗ
  const up = page.getByRole("button", { name: "Đưa SE3008 lên" });
  await up.focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => wishCodes(page)).toEqual(["SE3005", "SE3008", "SE3007"]);
  await expect(up).toBeFocused();
  await page.keyboard.press("Enter");
  await expect.poll(() => wishCodes(page)).toEqual(["SE3008", "SE3005", "SE3007"]);
  await expect(up).toBeFocused();
  await page.keyboard.press("Enter"); // đã ở đầu → không đổi
  await expect.poll(() => wishCodes(page)).toEqual(["SE3008", "SE3005", "SE3007"]);

  await page.getByRole("checkbox", { name: /^SE3005-02/ }).check();
  await page.getByRole("checkbox", { name: "Tránh buổi tối (tiết 13–16)" }).check();
  await expect(page.getByRole("status").filter({ hasText: "Bạn có thay đổi chưa lưu." })).toBeVisible();

  await page.getByRole("button", { name: "Lưu nguyện vọng" }).click();
  await expect(page.getByText(/^Đã lưu nguyện vọng · biên nhận [0-9a-f]{12}$/)).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Bạn có thay đổi chưa lưu." })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Nếu bạn bốc thăm lượt đầu" })).toBeVisible();
  await expect(page.locator(PRIMARY)).toHaveCount(1);

  // Tệp biên nhận: tải tại trình duyệt, TÍNH LẠI biên nhận từ chính tệp = biên nhận hiển thị
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Tải biên nhận (.json)" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^bien-nhan-nguyen-vong-[0-9a-f]{12}\.json$/);
  const file = JSON.parse(readFileSync((await download.path())!, "utf8")) as Record<string, string>;
  expect(file.version).toBe("NTT-NV/1");
  for (const k of ["periodId", "nonce", "commitmentSeen", "wishCanonical", "receipt"]) expect(file[k], k).toBeTruthy();
  const again = createHash("sha256")
    .update(`NTT-NV/1/receipt|${file.nonce}|${file.periodId}|${file.commitmentSeen}|${file.wishCanonical}`)
    .digest("hex");
  expect(again).toBe(file.receipt);
  expect(await shortReceipt(page)).toBe(file.receipt.slice(0, 12));
  const wish = JSON.parse(file.wishCanonical) as { courses: { sectionIds: string[] }[]; prefs: Record<string, unknown> };
  expect(wish.courses.map((c) => c.sectionIds.length)).toEqual([0, 1, 0]); // SE3008 · SE3005 (1 lớp) · SE3007
  expect(wish.prefs).toMatchObject({ avoidEvening: true, avoidEarly: false });
  await shot(page, "60-nguyen-vong-may");
});

test("thiếu tiên quyết: nút Thêm khóa kèm câu luật 2", async ({ page }) => {
  await openBuilder(page);
  await page.getByRole("button", { name: "Tất cả", exact: true }).click();
  await page.getByRole("textbox", { name: "Tìm mã hoặc tên học phần" }).fill("SE4999");
  const add = page.getByRole("button", { name: "Thêm SE4999 vào nguyện vọng" });
  await expect(add).toBeDisabled();
  await expect(add).toHaveAccessibleDescription(/^Chưa đạt học phần tiên quyết: SE4003 .*SE4004 /);
});

test("sửa rồi lưu lại → biên nhận ĐỔI (nonce mới); rút → chưa nộp", async ({ page }) => {
  await openBuilder(page);
  await expect.poll(() => wishCodes(page)).toEqual(["SE3008", "SE3005", "SE3007"]); // bộ soạn mở lại đúng nguyện vọng đã lưu
  const before = await shortReceipt(page);
  await page.getByRole("button", { name: "Bỏ SE3007 khỏi nguyện vọng" }).click();
  await page.getByRole("button", { name: "Lưu nguyện vọng" }).click();
  await expect(page.getByText(/^Đã lưu nguyện vọng · biên nhận [0-9a-f]{12}$/)).toBeVisible();
  await expect.poll(() => shortReceipt(page)).not.toBe(before);

  await page.getByRole("button", { name: "Rút nguyện vọng" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("không tham gia bốc thăm nữa");
  await dialog.getByRole("button", { name: "Rút nguyện vọng" }).click();
  await expect(page.getByText("Đã rút nguyện vọng.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Tải biên nhận (.json)" })).toHaveCount(0);
  await page.reload();
  await expect(page.getByText(/Chưa có học phần nào/)).toBeVisible();
});

test("Tổng quan có ô đợt nguyện vọng; trang Đăng ký có lời nhắc và vẫn ≤ 1 nút chính", async ({ page }) => {
  await page.goto("/sinh-vien");
  const card = page.getByRole("region", { name: "Đợt nguyện vọng đang mở" });
  await expect(card).toBeVisible();
  await card.getByRole("link", { name: "Nộp nguyện vọng →" }).click();
  await expect(page).toHaveURL(/\/sinh-vien\/nguyen-vong$/);

  await page.goto("/sinh-vien/dang-ky-hoc-phan");
  const note = page.getByRole("note").filter({ hasText: "[E2E] Đợt nguyện vọng" });
  await expect(note).toContainText("Bạn chưa nộp nguyện vọng.");
  await expect(note.getByRole("link", { name: "Nộp nguyện vọng →" })).toHaveAttribute("href", URL);
  await expect(note.locator('[data-slot="button"][data-variant="default"]')).toHaveCount(0); // lời nhắc = liên kết, không thêm nút chính
  expect(await page.locator(PRIMARY).count()).toBeLessThanOrEqual(1);
});

test("điện thoại 375px: không cuộn ngang, nút ↑ ↓ × ≥ 44px; React chưa chạy vẫn thấy trạng thái", async ({ browser }) => {
  const phone = await browser.newContext({ storageState: AUTH.student, viewport: { width: 375, height: 800 }, isMobile: true, hasTouch: true });
  try {
    const page = await phone.newPage();
    await openBuilder(page);
    await page.getByRole("button", { name: "Thêm SE3006 vào nguyện vọng" }).click();
    await page.getByRole("button", { name: "Thêm SE3902 vào nguyện vọng" }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    for (const name of ["Đưa SE3006 lên", "Đưa SE3006 xuống", "Bỏ SE3006 khỏi nguyện vọng"]) {
      const box = await page.getByRole("button", { name }).boundingBox();
      expect(box && Math.min(box.width, box.height), name).toBeGreaterThanOrEqual(44);
    }
    await shot(page, "60-nguyen-vong-dien-thoai");
  } finally {
    await phone.close();
  }

  // Không dùng `javaScriptEnabled: false` (trang khu vực stream sau <Suspense>, giới hạn có từ trước) → chặn gói JS của Next
  const nojs = await browser.newContext({ storageState: AUTH.student });
  try {
    await nojs.route("**/_next/static/**/*.js*", (route) => route.abort());
    const page = await nojs.newPage();
    await page.goto(URL);
    await expect(page.getByRole("heading", { level: 1, name: "Nguyện vọng đăng ký" })).toBeVisible();
    await expect(page.getByRole("heading", { name: /\[E2E\] Đợt nguyện vọng/ })).toBeVisible();
    await expect(page.getByText(/^Mã cam kết [0-9a-f]{16}…$/)).toBeVisible();
  } finally {
    await nojs.close();
  }
});

test("đã đóng: chỉ đọc, không nút Lưu, vẫn tải được tệp biên nhận", async ({ page }) => {
  await openBuilder(page);
  await page.getByRole("button", { name: "Thêm SE3005 vào nguyện vọng" }).click();
  await page.getByRole("button", { name: "Lưu nguyện vọng" }).click();
  await expect(page.getByText(/^Đã lưu nguyện vọng · biên nhận [0-9a-f]{12}$/)).toBeVisible();
  const receipt = await shortReceipt(page);

  testkit("preference-close", "--tag", "e2e");
  await page.reload();
  await expect(page.getByRole("status").filter({ hasText: "Đã đóng nhận nguyện vọng — chờ Phòng Đào tạo chốt danh sách." })).toBeVisible();
  await expect(page.getByRole("button", { name: "Lưu nguyện vọng" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Nguyện vọng đã nộp" })).toBeVisible();
  expect(await shortReceipt(page)).toBe(receipt);
  await expect(page.getByRole("button", { name: "Tải biên nhận (.json)" })).toBeVisible();
  await page.emulateMedia({ colorScheme: "dark" });
  await shot(page, "60-nguyen-vong-toi");
});
