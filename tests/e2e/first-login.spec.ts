import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { TEST_EMAIL_DOMAIN, TEST_PASSWORD_PREFIX } from "../../scripts/lib/fake-env.mjs";
import { audit } from "./a11y-audit";
import { AUTH, clearLoginAttempts, consentState, openDialog, shot, waitForHydration } from "./helpers";

/**
 * ĐĂNG NHẬP LẦN ĐẦU (T11.03): PĐT tạo SV với ngày sinh → mật khẩu ban đầu theo mẫu → vào lần đầu BẮT BUỘC đổi, mọi đường khác
 * bị chặn (gõ thẳng URL, tệp .ics, API) → đổi xong mới vào được; làm được cả khi tắt JavaScript.
 *
 * SV thử dùng dải mã `99…` (không trùng mã thật/mẫu) — `e2e-cleanup` xóa hồ sơ + tài khoản + phiên + nhật ký TRƯỚC và SAU lượt chạy.
 */

test.beforeEach(() => clearLoginAttempts());

const NEW_PASSWORD = "MatKhauRieng@9";
const FIRST = /\/doi-mat-khau-lan-dau$/;

/** Mã SV riêng mỗi ca (chạy lặp lại 2 lượt liên tiếp không đụng nhau). */
let seq = 0;
const newCode = () => `99${String(Date.now() % 1_000_000).padStart(6, "0")}${String(seq++ % 100).padStart(2, "0")}`;

type Created = { code: string; password: string };

/** PĐT tạo SV qua GIAO DIỆN, trả mật khẩu hiện 1 lần. */
async function createStudent(browser: Browser, dob = "2006-03-05", shotName?: string): Promise<Created> {
  const context = await browser.newContext({ storageState: AUTH.admin });
  try {
    const page = await context.newPage();
    await page.goto("/quan-tri/nguoi-dung");
    const dialog = await openDialog(page, page.getByRole("button", { name: "Thêm sinh viên" }));
    await expect(dialog).toContainText("mật khẩu ban đầu theo ngày sinh");
    const code = newCode();
    await dialog.getByLabel("Mã sinh viên").fill(code);
    await dialog.getByLabel("Họ và tên").fill("Sinh Viên Lần Đầu");
    await dialog.getByLabel("Ngành").click();
    await page.getByRole("option", { name: /Kỹ thuật phần mềm/ }).click();
    await dialog.getByLabel("Lớp sinh hoạt").fill("99E2E");
    // thiếu ngày sinh → báo lỗi tại ô, chưa tạo gì
    await dialog.getByRole("button", { name: "Tạo tài khoản" }).click();
    await expect(dialog.getByText("Nhập ngày sinh — dùng để tạo mật khẩu ban đầu.")).toBeVisible();
    await dialog.getByLabel("Ngày sinh").fill(dob);
    await dialog.getByLabel("Email trường cấp (tùy chọn)").fill(`E2E.${code}@${TEST_EMAIL_DOMAIN}`);
    await dialog.getByRole("button", { name: "Tạo tài khoản" }).click();
    const status = dialog.getByRole("status");
    await expect(status).toContainText(code);
    await expect(status).toContainText("bắt buộc đổi ngay, hết hạn");
    const [y, m, d] = dob.split("-");
    const password = `${TEST_PASSWORD_PREFIX}${d}${m}${y}`;
    await expect(status).toContainText(password);
    if (shotName) await shot(page, shotName, { fullPage: false });
    return { code, password };
  } finally {
    await context.close();
  }
}

async function login(page: Page, username: string, password: string, { js = true } = {}) {
  await page.goto("/dang-nhap");
  const box = page.getByLabel("Mã sinh viên / Mã giảng viên");
  if (js) await waitForHydration(box);
  await box.fill(username);
  await page.getByLabel("Mật khẩu", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
}

async function fillFirst(page: Page, current: string, next: string, confirm = next) {
  await page.getByLabel("Mật khẩu vừa dùng để đăng nhập").fill(current);
  await page.getByLabel("Mật khẩu mới", { exact: true }).fill(next);
  await page.getByLabel("Nhập lại mật khẩu mới").fill(confirm);
  await page.getByRole("button", { name: "Đổi mật khẩu và vào Ntt.site" }).click();
}

/** Ghi lại mọi URL đã đi qua — mật khẩu không bao giờ được nằm trên URL. */
function recordUrls(context: BrowserContext): string[] {
  const urls: string[] = [];
  context.on("request", (r) => urls.push(r.url()));
  return urls;
}

test("PĐT tạo SV → lần đầu bắt đổi, mọi đường khác bị chặn → đổi xong vào được", async ({ browser }) => {
  const sv = await createStudent(browser, "2006-03-05", "g11-tao-sinh-vien");
  const context = await browser.newContext({ storageState: consentState(true) });
  const urls = recordUrls(context);
  try {
    const page = await context.newPage();
    await page.goto("/dang-nhap");
    await expect(page.getByText(/hết hạn sau 14 ngày hoặc nhập sai 10 lần/)).toBeVisible(); // dòng tĩnh cho mọi người
    await login(page, sv.code, sv.password);
    await expect(page).toHaveURL(FIRST);
    // Mở thẳng (không chuyển trang mềm): Next giữ trang đăng nhập cũ trong <Activity> ẩn → id trùng giả
    await page.goto("/doi-mat-khau-lan-dau");
    await expect(page.getByRole("heading", { level: 1, name: "Đổi mật khẩu lần đầu" })).toBeVisible();
    expect(await audit(page)).toEqual([]);
    await shot(page, "g11-doi-mat-khau-lan-dau");

    // gõ thẳng URL khu vực + trang tài khoản → bị đưa lại; tệp .ics và luồng Trợ lý AI → từ chối
    for (const path of ["/sinh-vien", "/sinh-vien/tai-khoan", "/sinh-vien/dang-ky-hoc-phan", "/dang-nhap"]) {
      await page.goto(path);
      await expect(page, path).toHaveURL(FIRST);
    }
    const ics = await page.request.get("/sinh-vien/thoi-khoa-bieu/lich.ics");
    expect(ics.status()).toBe(403);
    expect(ics.headers()["content-type"] ?? "").not.toContain("text/calendar");
    expect((await page.request.get("/api/tro-ly")).status()).toBe(403);

    // mật khẩu yếu: chứa ngày sinh / mã SV / không khớp → báo lỗi tại ô, vẫn ở trang này
    await page.goto("/doi-mat-khau-lan-dau");
    await waitForHydration(page.getByLabel("Mật khẩu mới", { exact: true }));
    await fillFirst(page, sv.password, "Abc05032006");
    await expect(page.getByRole("alert").filter({ hasText: "ngày sinh" })).toBeVisible();
    await fillFirst(page, sv.password, `x${sv.code}`);
    await expect(page.getByRole("alert").filter({ hasText: "mã đăng nhập" })).toBeVisible();
    await fillFirst(page, sv.password, NEW_PASSWORD, "khac-hoan-toan-1");
    await expect(page.getByText("Nhập lại mật khẩu không khớp.")).toBeVisible();
    await expect(page).toHaveURL(FIRST);

    await fillFirst(page, sv.password, NEW_PASSWORD);
    await expect(page).toHaveURL(/\/sinh-vien$/);
    await expect(page.getByText("Xin chào").first()).toBeVisible();
    // đã đổi rồi thì trang này không còn dùng
    await page.goto("/doi-mat-khau-lan-dau");
    await expect(page).toHaveURL(/\/sinh-vien$/);
    expect(urls.filter((u) => /password=|MatKhauRieng|05032006/i.test(u)), "mật khẩu không bao giờ nằm trên URL").toEqual([]);
  } finally {
    await context.close();
  }

  // mật khẩu ban đầu hết dùng được; hộp "Email & ngày sinh" báo đã kích hoạt, mở lại đúng giá trị
  const other = await browser.newContext({ storageState: consentState(true) });
  try {
    const page = await other.newPage();
    await login(page, sv.code, sv.password);
    await expect(page.getByRole("alert").filter({ hasText: "chưa đúng" })).toBeVisible();
  } finally {
    await other.close();
  }
  const pdt = await browser.newContext({ storageState: AUTH.admin });
  try {
    const page = await pdt.newPage();
    await page.goto(`/quan-tri/nguoi-dung?vai-tro=sinh-vien&q=${sv.code}`);
    await expect(page.getByRole("cell", { name: sv.code, exact: true })).toBeVisible();
    await expect(page.getByRole("main"), "danh sách không hiện email").not.toContainText(TEST_EMAIL_DOMAIN);
    const dialog = await openDialog(page, page.getByRole("button", { name: `Email và ngày sinh ${sv.code}` }));
    await expect(dialog.getByText("Đã kích hoạt")).toBeVisible();
    await expect(dialog.getByLabel("Email trường cấp")).toHaveValue(`e2e.${sv.code}@${TEST_EMAIL_DOMAIN}`);
    await expect(dialog.getByLabel("Ngày sinh")).toHaveValue("2006-03-05");
    await shot(page, "g11-email-ngay-sinh", { fullPage: false });
    // miền lạ → báo tại ô; để trống + đổi ngày sinh → lưu được
    await dialog.getByLabel("Email trường cấp").fill("a@khac.example");
    await dialog.getByRole("button", { name: "Lưu" }).click();
    await expect(dialog.getByText("Email phải thuộc tên miền trường cấp đã cấu hình.")).toBeVisible();
    await dialog.getByLabel("Email trường cấp").fill("");
    await dialog.getByLabel("Ngày sinh").fill("2006-03-06");
    await dialog.getByRole("button", { name: "Lưu" }).click();
    await expect(page.getByText("Đã lưu email & ngày sinh")).toBeVisible();
    // form "Sửa" cũ không có ô email/ngày sinh (không thể xóa nhầm)
    await page.reload();
    const edit = await openDialog(page, page.getByRole("button", { name: `Sửa sinh viên ${sv.code}` }));
    await expect(edit.getByLabel(/email/i)).toHaveCount(0);
  } finally {
    await pdt.close();
  }
});

test("tắt JavaScript: đăng nhập lần đầu, đổi mật khẩu, đăng xuất đều làm được; URL không chứa mật khẩu", async ({ browser }) => {
  const sv = await createStudent(browser, "2005-12-31");
  const context = await browser.newContext({ storageState: consentState(true), javaScriptEnabled: false });
  const urls = recordUrls(context);
  try {
    const page = await context.newPage();
    await login(page, sv.code, sv.password, { js: false });
    await expect(page).toHaveURL(FIRST);
    // mật khẩu yếu: lỗi hiện từ máy chủ
    await fillFirst(page, sv.password, "Abc31122005");
    await expect(page.getByRole("alert").filter({ hasText: "ngày sinh" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "Đổi mật khẩu lần đầu" })).toBeVisible();
    // Đăng xuất rồi vào lại vẫn phải đổi
    await page.getByRole("button", { name: "Đăng xuất" }).click();
    await expect(page).toHaveURL(/\/dang-nhap$/);
    await login(page, sv.code, sv.password, { js: false });
    await expect(page).toHaveURL(FIRST);
    await fillFirst(page, sv.password, NEW_PASSWORD);
    await expect(page).toHaveURL(/\/sinh-vien$/);
    expect(urls.filter((u) => /password=|MatKhauRieng|31122005/i.test(u))).toEqual([]);
  } finally {
    await context.close();
  }
});

test("máy chung, phiên của người khác: con trỏ đang ở ô trống, bấm Đăng xuất 1 lần là ra", async ({ browser }) => {
  const { code, password } = await createStudent(browser);
  const context = await browser.newContext({ storageState: consentState(true) });
  try {
    const page = await context.newPage();
    await login(page, code, password);
    await expect(page).toHaveURL(/\/doi-mat-khau-lan-dau$/);
    await expect(page.getByText("Không phải tài khoản của bạn?")).toBeVisible();
    const field = page.getByLabel("Mật khẩu mới", { exact: true });
    await waitForHydration(field);
    await field.click();
    await page.getByRole("button", { name: "Đăng xuất" }).click();
    await expect(page).toHaveURL(/\/dang-nhap$/);
  } finally {
    await context.close();
  }
});

test("chưa đăng nhập mở trang đổi mật khẩu lần đầu → về đăng nhập", async ({ page }) => {
  await page.goto("/doi-mat-khau-lan-dau");
  await expect(page).toHaveURL(/\/dang-nhap$/);
});

test.describe("Trang Tài khoản", () => {
  test.use({ storageState: AUTH.student });
  test("form đổi mật khẩu là POST: Enter trước khi React chạy không đưa mật khẩu lên URL", async ({ browser }) => {
    const context = await browser.newContext({ storageState: AUTH.student });
    const urls = recordUrls(context);
    try {
      await context.route("**/_next/static/**/*.js*", (route) => route.abort()); // React không bao giờ hydrate
      const page = await context.newPage();
      await page.goto("/sinh-vien/tai-khoan");
      await page.getByLabel("Mật khẩu hiện tại").fill("khong-phai-mat-khau");
      await page.getByLabel("Mật khẩu mới", { exact: true }).fill("MatKhauThu@1");
      await page.getByLabel("Nhập lại mật khẩu mới").fill("MatKhauThu@1");
      await page.getByLabel("Nhập lại mật khẩu mới").press("Enter");
      await page.waitForLoadState("networkidle");
      expect(urls.filter((u) => /password=|MatKhauThu|khong-phai/i.test(u))).toEqual([]);
    } finally {
      await context.close();
    }
  });
});
