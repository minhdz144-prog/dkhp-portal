import { expect, test, type Page } from "@playwright/test";
import { TEST_EMAIL_DOMAIN } from "../../scripts/lib/fake-env.mjs";
import { testkit } from "../../scripts/lib/testkit";
import { audit } from "./a11y-audit";
import { AUTH, clearLoginAttempts, consentState, shot, waitForHydration } from "./helpers";

/**
 * QUÊN MẬT KHẨU bằng mã 1 lần qua mail (T11.04) — mail GIẢ (`mail_outbox`), đọc mã bằng `testkit last-mail`.
 * Tài khoản thử dải `99…` + miền `truong.example` (RFC 2606) → `e2e-cleanup` xóa; trần nâng qua `scripts/lib/fake-env.mjs` nên chạy
 * lặp lại được.
 */

test.beforeEach(() => clearLoginAttempts());

const OLD = "MatKhauCu@2026";
const NEW = "MatKhauMoi@77";
const SENT = /Nếu mã đăng nhập đúng và tài khoản có email trường cấp, mã đã được gửi/;
const INVALID = "Mã chưa đúng hoặc đã hết hạn.";

let seq = 0;
function makeAccount(): { username: string; email: string } {
  const username = `99${String(Date.now() % 1_000_000).padStart(6, "0")}${String(50 + (seq++ % 50)).padStart(2, "0")}`;
  const email = `quen.${username}@${TEST_EMAIL_DOMAIN}`;
  testkit("accounts-create", JSON.stringify([{ username, name: "Sinh Viên Quên", role: "student", email }]), OLD);
  return { username, email };
}

/** Mail gửi trong `after()` (sau phản hồi) → hỏi lại tới khi có. */
async function mailedCode(email: string, not?: string): Promise<string> {
  let code = "";
  await expect
    .poll(
      () => {
        try {
          code = testkit<{ code: string }>("last-mail", email).code;
        } catch {
          code = "";
        }
        return code !== "" && code !== not;
      },
      { timeout: 30_000, message: "chưa thấy thư giả" },
    )
    .toBe(true);
  return code;
}

const wrongOf = (code: string) => String((Number(code) + 1) % 100_000_000).padStart(8, "0");

async function requestCode(page: Page, username: string, { js = true } = {}) {
  await page.goto("/quen-mat-khau");
  const box = page.getByLabel("Mã sinh viên / Mã giảng viên");
  if (js) await waitForHydration(box);
  await box.fill(username);
  await page.getByRole("button", { name: "Gửi mã" }).click();
  await expect(page.getByText(SENT)).toBeVisible();
}

async function submitCode(page: Page, code: string, password: string, confirm = password) {
  await page.getByLabel("Mã 8 số trong thư").fill(code);
  await page.getByLabel("Mật khẩu mới", { exact: true }).fill(password);
  await page.getByLabel("Nhập lại mật khẩu mới").fill(confirm);
  await page.getByRole("button", { name: "Đặt mật khẩu mới" }).click();
}

async function login(page: Page, username: string, password: string) {
  await page.goto("/dang-nhap");
  const box = page.getByLabel("Mã sinh viên / Mã giảng viên");
  await waitForHydration(box);
  await box.fill(username);
  await page.getByLabel("Mật khẩu", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
}

test("luồng đủ: xin mã → sai 2 lần → tải lại trang → mật khẩu yếu → đúng → phiên cũ bị đăng xuất, mật khẩu cũ hỏng", async ({ browser }) => {
  const { username, email } = makeAccount();
  const other = await browser.newContext({ storageState: consentState(true) }); // thiết bị khác đang đăng nhập
  const context = await browser.newContext({ storageState: consentState(true) });
  const urls: string[] = [];
  context.on("request", (r) => urls.push(r.url()));
  try {
    const device = await other.newPage();
    await login(device, username, OLD);
    await expect(device).toHaveURL(/\/sinh-vien$/);

    const page = await context.newPage();
    await page.goto("/dang-nhap");
    await page.getByRole("link", { name: "Quên mật khẩu?" }).click();
    await expect(page).toHaveURL(/\/quen-mat-khau$/);
    await page.goto("/quen-mat-khau"); // mở thẳng: Next giữ trang cũ trong <Activity> → id trùng giả
    expect(await audit(page)).toEqual([]);
    await requestCode(page, username);
    await expect(page).toHaveURL(/\?yc=[A-Za-z0-9_-]{20,}$/);
    expect(await audit(page)).toEqual([]);
    await shot(page, "g11-quen-mat-khau");
    const code = await mailedCode(email);

    for (let i = 0; i < 2; i++) {
      await submitCode(page, wrongOf(code), NEW);
      await expect(page.getByRole("alert").filter({ hasText: INVALID })).toBeVisible();
    }
    // Tải lại giữa chừng (điện thoại giải phóng tab): vẫn ở bước 2
    await page.reload();
    await expect(page.getByText(SENT)).toBeVisible();
    await waitForHydration(page.getByLabel("Mã 8 số trong thư"));
    // Kiểm tra ở ô: mã không đủ 8 số, nhập lại không khớp
    await submitCode(page, "123", NEW, "khac-nhau-1");
    await expect(page.getByText("Mã gồm 8 chữ số trong thư.")).toBeVisible();
    await expect(page.getByText("Nhập lại mật khẩu không khớp.")).toBeVisible();
    // Mật khẩu quá dễ đoán → báo lý do, mã CHƯA bị tiêu và vẫn nằm trong ô
    await submitCode(page, code, `abc${username}`);
    await expect(page.getByRole("alert").filter({ hasText: "mã đăng nhập" })).toBeVisible();
    await expect(page.getByLabel("Mã 8 số trong thư")).toHaveValue(code);
    await submitCode(page, `${code.slice(0, 4)} ${code.slice(4)}`, NEW); // dán có dấu cách vẫn nhận
    await expect(page.getByText("Đã đặt mật khẩu mới.")).toBeVisible();
    await expect(page, "xong thì mã yêu cầu rời khỏi URL").toHaveURL(/\/quen-mat-khau$/);
    await shot(page, "g11-quen-mat-khau-xong");

    // Không cookie / khóa lưu trữ mới
    expect(await context.cookies()).toEqual([]);
    expect(await page.evaluate(() => ({ l: Object.keys(localStorage), s: Object.keys(sessionStorage) }))).toEqual({ l: ["ntt.consent"], s: [] });

    // Thiết bị khác bị đăng xuất; mật khẩu cũ hỏng; mật khẩu mới vào được
    await device.goto("/sinh-vien");
    await expect(device).toHaveURL(/\/dang-nhap/);
    await page.getByRole("link", { name: "Đăng nhập", exact: true }).click();
    await expect(page).toHaveURL(/\/dang-nhap$/);
    await login(page, username, OLD);
    await expect(page.getByRole("alert").filter({ hasText: "chưa đúng" })).toBeVisible();
    await login(page, username, NEW);
    await expect(page).toHaveURL(/\/sinh-vien$/);
    expect(urls.filter((u) => u.includes(code) || /MatKhau|password=/i.test(u)), "mã / mật khẩu không nằm trên URL").toEqual([]);
  } finally {
    await other.close();
    await context.close();
  }
});

test("tài khoản không tồn tại / PĐT: giao diện y hệt tài khoản thật", async ({ page }) => {
  const { username } = makeAccount();
  const seen: string[] = [];
  for (const name of [username, "9900000000", "phongdaotao"]) {
    await requestCode(page, name);
    await submitCode(page, "00000000", NEW);
    await expect(page.getByRole("alert").filter({ hasText: INVALID })).toBeVisible();
    // bỏ số giây đếm ngược của nút "Gửi lại mã" + chính mã đăng nhập người dùng vừa gõ
    await expect(page.getByText("Mã đăng nhập bạn vừa nhập:")).toContainText(name);
    seen.push((await page.getByRole("main").innerText()).replace(/chờ \d+ giây/, "chờ … giây").replace(name, "<mã>"));
  }
  expect(seen[1]).toBe(seen[0]);
  expect(seen[2]).toBe(seen[0]);
});

test("tắt JavaScript: làm được cả 2 bước, kể cả khi nhập sai rồi sửa", async ({ browser }) => {
  const { username, email } = makeAccount();
  const context = await browser.newContext({ storageState: consentState(true), javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    await requestCode(page, username, { js: false });
    const code = await mailedCode(email);
    await submitCode(page, wrongOf(code), NEW);
    await expect(page.getByRole("alert").filter({ hasText: INVALID })).toBeVisible();
    await expect(page.getByText(SENT), "vẫn ở bước 2").toBeVisible();
    await submitCode(page, code, NEW);
    await expect(page.getByText("Đã đặt mật khẩu mới.")).toBeVisible();
  } finally {
    await context.close();
  }
});

test("Gửi lại mã: chờ 60 giây; mã mới thay mã cũ của CHÍNH mình", async ({ page }) => {
  const { username, email } = makeAccount();
  await page.clock.install();
  await requestCode(page, username);
  const first = await mailedCode(email);
  const before = page.url();
  const resend = page.getByRole("button", { name: /Gửi lại mã/ });
  await page.clock.runFor(1_000);
  await expect(resend).toBeDisabled();
  await expect(resend).toContainText("chờ");
  await page.clock.runFor(61_000);
  await expect(resend).toBeEnabled();
  await resend.click();
  await expect.poll(() => page.url()).not.toBe(before);
  await expect(page, "URL giữ cả mã yêu cầu trước").toHaveURL(/\?yc=[A-Za-z0-9_-]{20,}~[A-Za-z0-9_-]{20,}$/);
  const second = await mailedCode(email, first);
  await submitCode(page, first, NEW);
  await expect(page.getByRole("alert").filter({ hasText: INVALID }), "mã cũ hết dùng được").toBeVisible();
  await page.reload(); // chuỗi 2 mã yêu cầu ở URL vẫn dùng được sau khi tải lại
  await waitForHydration(page.getByLabel("Mã 8 số trong thư"));
  await submitCode(page, second, NEW);
  await expect(page.getByText("Đã đặt mật khẩu mới.")).toBeVisible();
});

test("gõ nhầm mã đăng nhập: thấy mã vừa gõ và quay lại bước 1 được (kể cả khi tắt JavaScript)", async ({ browser }) => {
  for (const js of [true, false]) {
    const context = await browser.newContext({ storageState: consentState(true), javaScriptEnabled: js });
    try {
      const page = await context.newPage();
      await requestCode(page, "9900000009", { js });
      await expect(page.getByText("Mã đăng nhập bạn vừa nhập:")).toContainText("9900000009");
      if (js) await expect(page.getByLabel("Mã 8 số trong thư"), "sang bước 2 → con trỏ ở ô mã").toBeFocused();
      await page.getByRole("link", { name: "Nhập mã đăng nhập khác" }).click();
      await expect(page).toHaveURL(/\/quen-mat-khau$/);
      await expect(page.getByLabel("Mã sinh viên / Mã giảng viên")).toHaveValue("");
      await expect(page.getByText(SENT)).toHaveCount(0);
    } finally {
      await context.close();
    }
  }
});

test("con trỏ đang ở ô mật khẩu TRỐNG mà bấm 'Quên mật khẩu?': 1 lần bấm là sang trang (báo lỗi khi rời ô từng đẩy liên kết đi chỗ khác)", async ({ page }) => {
  await page.goto("/dang-nhap");
  const box = page.getByLabel("Mã sinh viên / Mã giảng viên");
  await waitForHydration(box);
  await box.fill("2451010001");
  await page.getByLabel("Mật khẩu", { exact: true }).click();
  await page.getByRole("link", { name: "Quên mật khẩu?" }).click();
  await expect(page).toHaveURL(/\/quen-mat-khau$/);
});

test("máy chung: rời trang rồi quay lại → form mới, không còn mã / mật khẩu / kết quả của người trước", async ({ page }) => {
  // (a) bỏ dở ở bước 2
  await page.goto("/dang-nhap");
  await waitForHydration(page.getByLabel("Mã sinh viên / Mã giảng viên"));
  await page.getByRole("link", { name: "Quên mật khẩu?" }).click();
  const box = page.getByLabel("Mã sinh viên / Mã giảng viên").last();
  await expect(page).toHaveURL(/\/quen-mat-khau$/);
  await waitForHydration(box);
  await box.fill("9900000008");
  await page.getByRole("button", { name: "Gửi mã" }).click();
  await expect(page.getByText(SENT)).toBeVisible();
  await page.getByLabel("Mã 8 số trong thư").fill("12345678");
  await page.getByLabel("Mật khẩu mới", { exact: true }).fill("BiMat@Nguoi1");
  await page.getByRole("link", { name: "← Về đăng nhập" }).click();
  await expect(page).toHaveURL(/\/dang-nhap$/);
  await expect
    .poll(() => page.evaluate(() => [...document.querySelectorAll("input")].map((i) => i.value).filter((v) => /12345678|BiMat/.test(v))))
    .toEqual([]);
  await page.getByRole("link", { name: "Quên mật khẩu?" }).click();
  await expect(page).toHaveURL(/\/quen-mat-khau$/);
  await expect(page.getByRole("button", { name: "Gửi mã" })).toBeVisible();
  await expect(page.getByText(SENT)).toHaveCount(0);

  // (b) đã làm xong
  const { username, email } = makeAccount();
  await requestCode(page, username);
  await submitCode(page, await mailedCode(email), NEW);
  await expect(page.getByText("Đã đặt mật khẩu mới.")).toBeVisible();
  await page.getByRole("link", { name: "Đăng nhập", exact: true }).click();
  await expect(page).toHaveURL(/\/dang-nhap$/);
  await page.getByRole("link", { name: "Quên mật khẩu?" }).click();
  await expect(page).toHaveURL(/\/quen-mat-khau$/);
  await expect(page.getByRole("button", { name: "Gửi mã" })).toBeVisible();
  await expect(page.getByText("Đã đặt mật khẩu mới.")).toHaveCount(0);
});

test("điện thoại 412px: form không tràn, ô mã mở bàn phím số", async ({ browser }) => {
  const context = await browser.newContext({ storageState: consentState(true), viewport: { width: 412, height: 915 } });
  try {
    const page = await context.newPage();
    await requestCode(page, "9900000001");
    await expect(page.getByLabel("Mã 8 số trong thư")).toHaveAttribute("inputmode", "numeric");
    await expect(page.getByLabel("Mã 8 số trong thư")).toHaveAttribute("autocomplete", "one-time-code");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await shot(page, "g11-quen-mat-khau-dt");
  } finally {
    await context.close();
  }
});

test.describe("đang đăng nhập", () => {
  test.use({ storageState: AUTH.student });
  test("vẫn mở được trang (quên mật khẩu của tài khoản khác trên máy chung)", async ({ page }) => {
    await page.goto("/quen-mat-khau");
    await expect(page.getByRole("heading", { level: 1, name: "Quên mật khẩu" })).toBeVisible();
  });
});
