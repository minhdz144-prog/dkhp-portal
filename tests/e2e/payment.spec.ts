import { expect, test, type Page } from "@playwright/test";
import { HINTS_KEY, HINTS_OFF_STATE, serializeHints } from "@/lib/guide/hints-storage";
import { testkit } from "../../scripts/lib/testkit";
import { audit } from "./a11y-audit";
import { AUTH, DEMO, clearLoginAttempts, shot, waitForHydration } from "./helpers";
import { consentState, E2E_BASE_URL } from "./storage-state";

/**
 * THANH TOÁN HỌC PHÍ (Gđ 14, P3) — cổng GIẢ LẬP (`PAYMENT_PROVIDER=fake`, ký bằng bí mật THỬ; global setup dừng nếu backend
 * không phải đồ giả). Fixture `testkit payment-fixture --tag e2e`: 3 SV seed — PAY (còn nợ) · CREDIT (đã trả thừa 500.000 đ)
 * · REVIEW (1 giao dịch cần đối soát). `payment-reset` ĐẦU MỖI ca → các ca độc lập, chạy lại được; `payment-undo` cuối.
 */

type Fx = { pay: string; credit: string; review: string };
let fx: Fx;
const money = (n: number) => `${new Intl.NumberFormat("vi-VN").format(n)} đ`;

test.describe.configure({ mode: "serial" });
test.use({ storageState: consentState(true, E2E_BASE_URL) });
test.beforeAll(() => {
  fx = testkit<Fx>("payment-fixture", "--tag", "e2e");
});
test.afterAll(() => {
  testkit("payment-undo", "--tag", "e2e");
});
test.beforeEach(() => {
  testkit("payment-reset", "--tag", "e2e");
  clearLoginAttempts();
});

async function loginAs(page: Page, username: string) {
  await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [HINTS_KEY, serializeHints(HINTS_OFF_STATE)] as const);
  await page.goto("/dang-nhap");
  const user = page.getByLabel("Mã sinh viên / Mã giảng viên");
  await waitForHydration(user);
  await user.fill(username);
  await page.getByLabel("Mật khẩu", { exact: true }).fill(DEMO.password);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(page).toHaveURL(/\/sinh-vien$/);
}

/** Mở trang Học phí, đọc số còn phải nộp, bấm Thanh toán → hộp xác nhận → sang cổng giả lập. Trả số tiền + mã lệnh. */
async function startPayment(page: Page): Promise<{ amount: number; ref: string }> {
  await page.goto("/sinh-vien/hoc-phi");
  const pay = page.getByRole("button", { name: /^Thanh toán .* qua VNPay$/ });
  await waitForHydration(pay);
  const amount = Number((await pay.innerText()).replace(/[^0-9]/g, ""));
  await pay.click();
  await page.getByRole("dialog").getByRole("button", { name: "Tiếp tục tới VNPay" }).click();
  await expect(page).toHaveURL(/\/sinh-vien\/hoc-phi\/cong-gia-lap\?ref=HP[0-9]{6}[A-Z2-7]{12}$/);
  const ref = new URL(page.url()).searchParams.get("ref")!;
  await expect(page.getByText(money(amount))).toBeVisible();
  return { amount, ref };
}

async function choose(page: Page, label: string) {
  const btn = page.getByRole("button", { name: new RegExp(`^${label}${label === "Thành công" ? " VNPay" : ""}`) });
  await waitForHydration(btn);
  await btn.click();
  await expect(page).toHaveURL(/\/sinh-vien\/hoc-phi\/ket-qua\?/);
}

test("E9 thanh toán thành công (IPN + trả về) → số dư 0, lịch sử, 1 thông báo", async ({ page }) => {
  await loginAs(page, fx.pay);
  await page.goto("/sinh-vien/hoc-phi");
  await expect(page.getByRole("note").filter({ hasText: "Cổng thanh toán giả lập (kiểm thử)" })).toBeVisible();
  await shot(page, "86-sv-hoc-phi-thanh-toan");
  const { amount, ref } = await startPayment(page);
  await shot(page, "87-cong-gia-lap");
  await choose(page, "Thành công");
  const result = page.getByTestId("ket-qua-thanh-toan");
  await expect(result).toContainText(`Đã thanh toán ${money(amount)}`);
  await expect(result).toContainText(ref);
  await shot(page, "88-ket-qua-thanh-toan");
  // Chuông ở thanh trên cập nhật NGAY trên trang kết quả, không cần tải lại (Minh gặp khi trả thẻ VNPay thật 30/11)
  await page.getByRole("button", { name: /^Thông báo: \d+ chưa đọc$/ }).click();
  await expect(page.getByRole("menuitem", { name: new RegExp(`Đã nhận học phí ${money(amount)}`) })).toHaveCount(1);
  await page.keyboard.press("Escape");

  await page.goto("/sinh-vien/hoc-phi");
  await expect(page.getByRole("definition").filter({ hasText: /^0 đ$/ }).first()).toBeVisible();
  const history = page.getByRole("region", { name: "Lịch sử giao dịch" });
  await expect(history.getByRole("row").filter({ hasText: ref })).toContainText("Đã thanh toán");
  await expect(page.getByRole("button", { name: /^Thanh toán .* qua VNPay$/ })).toHaveCount(0);
  await page.getByRole("button", { name: /^Thông báo: \d+ chưa đọc$/ }).click();
  await expect(page.getByRole("menuitem", { name: new RegExp(`Đã nhận học phí ${money(amount)}`) })).toHaveCount(1);
});

test("E10 thành công nhưng KHÔNG có IPN → trang trả về có chữ ký hoàn tất", async ({ page }) => {
  await loginAs(page, fx.pay);
  const { amount } = await startPayment(page);
  await choose(page, "Thành công nhưng không gửi IPN");
  await expect(page.getByTestId("ket-qua-thanh-toan")).toContainText(`Đã thanh toán ${money(amount)}`);
});

test("E11 chuỗi trả về bị sửa chữ ký → 'dữ liệu không hợp lệ — đã hỏi lại VNPay' → vẫn Đã thanh toán (querydr)", async ({ page }) => {
  await loginAs(page, fx.pay);
  const { amount } = await startPayment(page);
  const { returnQuery } = testkit<{ returnQuery: string }>("payment-fake-complete", "--tag", "e2e", "--code", fx.pay, "--outcome", "success_no_ipn");
  const tampered = returnQuery.replace(/vnp_SecureHash=([0-9a-f])/, (_m, c: string) => `vnp_SecureHash=${c === "0" ? "1" : "0"}`);
  expect(tampered).not.toBe(returnQuery);
  await page.goto(`/sinh-vien/hoc-phi/ket-qua?${tampered}`);
  const result = page.getByTestId("ket-qua-thanh-toan");
  await expect(result).toContainText(`Đã thanh toán ${money(amount)}`);
  await expect(result).toContainText("Dữ liệu trả về không hợp lệ — đã hỏi lại VNPay");
});

test("E12 hủy giao dịch → báo hủy, số dư giữ nguyên, tạo được lệnh mới", async ({ page }) => {
  await loginAs(page, fx.pay);
  const first = await startPayment(page);
  await choose(page, "Hủy giao dịch");
  await expect(page.getByTestId("ket-qua-thanh-toan")).toContainText("Bạn đã hủy giao dịch.");
  const second = await startPayment(page);
  expect(second.amount).toBe(first.amount);
  expect(second.ref).not.toBe(first.ref);
});

test("E13 2 tab cùng bấm Thanh toán → CÙNG 1 mã lệnh", async ({ page, context }) => {
  await loginAs(page, fx.pay);
  const other = await context.newPage();
  for (const p of [page, other]) {
    await p.goto("/sinh-vien/hoc-phi");
    const pay = p.getByRole("button", { name: /^Thanh toán .* qua VNPay$/ });
    await waitForHydration(pay);
    await pay.click();
  }
  await Promise.all([page, other].map((p) => p.getByRole("dialog").getByRole("button", { name: "Tiếp tục tới VNPay" }).click()));
  for (const p of [page, other]) await expect(p).toHaveURL(/cong-gia-lap\?ref=/);
  expect(new URL(page.url()).searchParams.get("ref")).toBe(new URL(other.url()).searchParams.get("ref"));
});

test("E14 SV khác mở trang trả về với mã lệnh của SV-PAY → Không tìm thấy giao dịch", async ({ page, browser }) => {
  await loginAs(page, fx.pay);
  const { ref } = await startPayment(page);
  const ctx = await browser.newContext({ storageState: AUTH.student });
  const stranger = await ctx.newPage();
  await stranger.goto(`/sinh-vien/hoc-phi/ket-qua?vnp_TxnRef=${ref}&vnp_ResponseCode=00`);
  await expect(stranger.getByTestId("ket-qua-thanh-toan")).toContainText("Không tìm thấy giao dịch");
  await stranger.goto(`/sinh-vien/hoc-phi/cong-gia-lap?ref=${ref}`);
  await expect(stranger.getByText(/không tìm thấy|404/i).first()).toBeVisible();
  await ctx.close();
});

test("E15 lệnh chờ quá hạn → mở trang Học phí tự hỏi lại → Hết hạn, nút Thanh toán dùng được", async ({ page }) => {
  await loginAs(page, fx.pay);
  const { ref } = await startPayment(page);
  await page.goto("/sinh-vien/hoc-phi");
  await expect(page.getByTestId("lenh-cho")).toContainText(ref);
  testkit("payment-age", "--tag", "e2e", "--code", fx.pay, "--minutes", "30");
  await page.goto("/sinh-vien/hoc-phi");
  await expect(page.getByRole("button", { name: /^Thanh toán .* qua VNPay$/ })).toBeVisible();
  await expect(page.getByTestId("lenh-cho")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Lịch sử giao dịch" }).getByRole("row").filter({ hasText: ref })).toContainText("Hết hạn");
});

test("E16 a11y + 375px: trang Học phí có thanh toán, cổng giả lập, trang trả về", async ({ page }) => {
  await loginAs(page, fx.pay);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/sinh-vien/hoc-phi");
  await expect(page.getByRole("button", { name: /^Thanh toán .* qua VNPay$/ })).toBeVisible();
  const issues: string[] = [];
  const check = async (name: string) => {
    for (const i of await audit(page)) issues.push(`${name} ${i.rule}: ${i.detail}`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (overflow > 0) issues.push(`${name}: cuộn ngang ${overflow}px`);
  };
  await check("hoc-phi");
  await startPayment(page);
  await check("cong-gia-lap");
  await choose(page, "Không đủ số dư");
  await expect(page.getByTestId("ket-qua-thanh-toan")).toContainText("Tài khoản không đủ số dư.");
  await check("ket-qua");
  await shot(page, "89-ket-qua-375", { fullPage: false });
  expect(issues).toEqual([]);
});

test.describe("Phòng Đào tạo", () => {
  test("E17 lọc Thừa → Đánh dấu đã hoàn (hiện mã GD VNPay) → hàng hết thừa; SV thấy Đã hoàn + thông báo", async ({ page, browser }) => {
    const ctx = await browser.newContext({ storageState: AUTH.admin });
    const admin = await ctx.newPage();
    await admin.goto("/quan-tri/hoc-phi?loc=thua");
    const row = admin.getByRole("row").filter({ hasText: fx.credit });
    await expect(row).toContainText(money(-500_000));
    const open = row.getByRole("button", { name: "Đánh dấu đã hoàn" });
    await waitForHydration(open);
    await open.click();
    const dialog = admin.getByRole("dialog");
    await expect(dialog).toContainText("mã GD VNPay");
    await expect(dialog).toContainText(money(500_000));
    await dialog.getByLabel("Ghi chú (gửi kèm thông báo cho SV)").fill("Đã chuyển khoản hoàn E2E");
    await shot(admin, "90-pdt-hoan-tay", { fullPage: false });
    await dialog.getByRole("checkbox").check();
    await dialog.getByRole("button", { name: "Xác nhận đã hoàn" }).click();
    await expect(admin.getByText(`Đã ghi nhận hoàn ${money(500_000)} cho SV ${fx.credit}`)).toBeVisible();
    await admin.goto(`/quan-tri/hoc-phi?q=${fx.credit}`);
    await expect(admin.getByRole("row").filter({ hasText: fx.credit })).toContainText("Đã đủ");
    await ctx.close();

    await loginAs(page, fx.credit);
    await page.goto("/sinh-vien/hoc-phi");
    await expect(page.getByRole("region", { name: "Lịch sử giao dịch" })).toContainText("Đã hoàn");
    await page.getByRole("button", { name: /^Thông báo: \d+ chưa đọc$/ }).click();
    await expect(page.getByRole("menuitem", { name: new RegExp(`Phòng Đào tạo đã hoàn ${money(500_000)} học phí`) })).toBeVisible();
  });

  test("E18 lọc Cần đối soát → SV-REVIEW; SV-REVIEW thấy cảnh báo, KHÔNG có nút Thanh toán", async ({ page, browser }) => {
    const ctx = await browser.newContext({ storageState: AUTH.admin });
    const admin = await ctx.newPage();
    await admin.goto("/quan-tri/hoc-phi?loc=doi-soat");
    await expect(admin.getByRole("row").filter({ hasText: fx.review })).toContainText("Cần đối soát");
    await shot(admin, "91-pdt-can-doi-soat");
    await ctx.close();

    await loginAs(page, fx.review);
    await page.goto("/sinh-vien/hoc-phi");
    await expect(page.getByRole("alert").filter({ hasText: "Có giao dịch đang đối soát với VNPay" })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Thanh toán .* qua VNPay$/ })).toHaveCount(0);
  });
});
