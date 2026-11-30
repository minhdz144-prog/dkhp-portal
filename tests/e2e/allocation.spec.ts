import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { testkit } from "../../scripts/lib/testkit";
import { AUTH, DEMO, shot, waitForHydration } from "./helpers";

/**
 * TRỌN VÒNG ĐĂNG KÝ THEO NGUYỆN VỌNG (Gđ 12, T12.04): SV nộp + TẢI tệp biên nhận → đóng đợt (testkit) → PĐT: cần chú ý → chạy thử →
 * chốt → phân bổ (giữ chỗ) → ghi theo lô (2 tab, tạm dừng, tiếp tục) → thống kê + CSV + kiểm toán 6 ✓ → SV: kết quả + tự kiểm 6 ✓
 * BẰNG TỆP đã tải + đúng 1 thông báo + TKB có lớp được xếp. Số ngẫu nhiên công cộng `fake` (có ngay lúc chốt). `preference-undo`
 * ở `afterAll` hủy mọi đăng ký đã ghi (đường lõi), trả chỗ + ngày đợt trực tiếp.
 */

const PRIMARY = 'main [data-slot="button"][data-variant="default"]';
const BUSY = /Đang ghi ở nơi khác/;
const RECEIPT = path.join("test-results", "nguyen-vong-bien-nhan.json");
let periodUrl = "";
let digest = "";

test.describe.configure({ mode: "serial" });

test.beforeAll(() => {
  testkit("preference-undo", "--tag", "e2e");
  testkit("preference-demo", "--state", "open", "--tag", "e2e");
});
test.afterAll(() => {
  testkit("preference-undo", "--tag", "e2e");
});

async function confirmIn(page: Page, button: string) {
  await page.getByRole("button", { name: button }).click();
  await page.getByRole("dialog").getByRole("button", { name: button }).click();
}

test("SV nộp nguyện vọng và tải tệp biên nhận; đợt đóng", async ({ browser }) => {
  const ctx = await browser.newContext({ storageState: AUTH.student });
  try {
    const page = await ctx.newPage();
    await page.goto("/sinh-vien/nguyen-vong");
    const add = page.getByRole("button", { name: "Thêm SE3005 vào nguyện vọng" });
    await waitForHydration(add);
    await add.click();
    await page.getByRole("button", { name: "Thêm SE3007 vào nguyện vọng" }).click();
    await page.getByRole("button", { name: "Lưu nguyện vọng" }).click();
    await expect(page.getByText(/^Đã lưu nguyện vọng · biên nhận [0-9a-f]{12}$/)).toBeVisible();
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Tải biên nhận (.json)" }).click()]);
    await download.saveAs(RECEIPT);
  } finally {
    await ctx.close();
  }
  testkit("preference-close", "--tag", "e2e");
});

test("PĐT: cần chú ý → chạy thử → chốt → phân bổ → ghi (2 tab, tạm dừng, tiếp tục) → thống kê, CSV, kiểm toán", async ({ browser }) => {
  test.setTimeout(240_000);
  const ctx = await browser.newContext({ storageState: AUTH.admin });
  try {
    const page = await ctx.newPage();
    await page.goto("/quan-tri");
    await expect(page.getByRole("link", { name: /nguyện vọng ở “\[E2E\] Đợt nguyện vọng[^”]*” đã đóng — chưa chốt danh sách/ })).toBeVisible();
    await expect(page.locator(PRIMARY)).toHaveCount(0); // bảng điều khiển: 0 nút chính

    await page.goto("/quan-tri/dot-nguyen-vong");
    const row = page.getByRole("row").filter({ hasText: "[E2E] Đợt nguyện vọng" });
    await expect(row).toContainText("Đã đóng · Chưa chốt");
    await row.getByRole("link", { name: /\[E2E\] Đợt nguyện vọng/ }).click();
    await expect(page.getByRole("heading", { level: 1, name: /\[E2E\] Đợt nguyện vọng/ })).toBeVisible();
    periodUrl = new URL(page.url()).pathname;
    await expect(page.locator(PRIMARY)).toHaveCount(1); // "Chốt danh sách"

    // Chạy thử: chỉ số tổng hợp, KHÔNG dữ liệu từng SV (không chuỗi 10 chữ số = mã SV)
    const dry = page.getByRole("region", { name: "Chạy thử" });
    await waitForHydration(dry.getByRole("button", { name: "Chạy thử" }));
    await dry.getByRole("button", { name: "5 lần" }).click();
    await dry.getByRole("button", { name: "Chạy thử" }).click();
    await expect(dry.getByText(/^Đã chạy \d+\/5 lần/)).toBeVisible({ timeout: 30_000 });
    expect(await dry.textContent()).not.toMatch(/\d{10}/);
    await shot(page, "61-phan-bo-truoc-chot");

    await confirmIn(page, "Chốt danh sách");
    await expect(page.getByRole("heading", { name: /^Danh sách đã chốt/ })).toBeVisible();
    await expect(page.locator(PRIMARY)).toHaveCount(1); // "Phân bổ chính thức"

    await confirmIn(page, "Phân bổ chính thức");
    const ghi = page.getByRole("button", { name: "Ghi kết quả" });
    await expect(ghi).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole("progressbar", { name: "Tiến độ ghi kết quả" })).toHaveAttribute("aria-valuenow", "0");
    await expect(page.getByRole("heading", { name: "Kết quả từng sinh viên" })).toHaveCount(0); // chưa ghi xong → không bảng từng SV
    await expect(page.locator(PRIMARY)).toHaveCount(1);
    await shot(page, "61-phan-bo-cho-ghi");

    // 2 tab cùng ghi: đúng 1 tab nhận "Đang ghi ở nơi khác" (khóa 1 người ghi)
    const tab2 = await ctx.newPage();
    await tab2.goto(periodUrl);
    await waitForHydration(tab2.getByRole("button", { name: "Ghi kết quả" }));
    await waitForHydration(ghi);
    await ghi.click();
    await tab2.getByRole("button", { name: "Ghi kết quả" }).click();
    await expect.poll(async () => (await page.getByText(BUSY).count()) + (await tab2.getByText(BUSY).count()), { timeout: 30_000 }).toBe(1);

    // Tạm dừng tab đang ghi → tải lại → "Tiếp tục ghi" tới xong
    const writer = (await page.getByRole("button", { name: "Tạm dừng" }).count()) > 0 ? page : tab2;
    const done = writer.getByText(/Đã ghi xong lúc/);
    await writer.getByRole("button", { name: "Tạm dừng" }).click({ timeout: 5_000 }).catch(() => {}); // có thể vừa ghi xong
    await expect(writer.getByText("Đã tạm dừng — bấm “Tiếp tục ghi” để ghi tiếp.").or(done)).toBeVisible({ timeout: 60_000 });
    if ((await done.count()) === 0) {
      await writer.reload();
      const resume = writer.getByRole("button", { name: "Tiếp tục ghi" });
      await waitForHydration(resume);
      await resume.click();
    }
    await expect(done).toBeVisible({ timeout: 150_000 });
    await tab2.close();
    if (writer !== page) await page.reload();
    await expect(page.getByText(/Đã ghi xong lúc/)).toBeVisible();

    // Xong: thống kê + bảng từng SV + CSV + kiểm toán; 0 nút chính
    await expect(page.getByRole("heading", { name: "Thống kê phân bổ" })).toBeVisible();
    await expect(page.getByRole("row").filter({ hasText: DEMO.student })).toBeVisible();
    await expect(page.locator(PRIMARY)).toHaveCount(0);
    const [csv] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Tải CSV" }).click()]);
    const text = readFileSync((await csv.path())!, "utf8");
    expect(text.charCodeAt(0)).toBe(0xfeff); // BOM → Excel đọc đúng tiếng Việt
    expect(text).toContain("Lượt,Mã SV,Họ tên,Nhóm,Học phần nhận (mã lớp),Học phần không nhận (lý do),Ghi kết quả");
    expect(text).toContain(DEMO.student);

    const audit = page.getByRole("region", { name: "Kiểm toán" });
    await audit.getByRole("button", { name: "Kiểm toán" }).click();
    await expect(audit.getByLabel("Khớp", { exact: true })).toHaveCount(6, { timeout: 60_000 });
    await expect(audit.getByLabel("Không khớp", { exact: true })).toHaveCount(0);
    digest = (await page.getByText(/^Mã kết quả/).locator("code").getAttribute("title")) ?? "";
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
    await shot(page, "61-phan-bo-xong");
    await page.emulateMedia({ colorScheme: "dark" });
    await shot(page, "61-phan-bo-xong-toi");
  } finally {
    await ctx.close();
  }
});

test("SV: kết quả + tự kiểm 6 ✓ bằng TỆP biên nhận + đúng 1 thông báo + TKB có lớp được xếp; phiên SV không tải được CSV", async ({ browser }) => {
  const ctx = await browser.newContext({ storageState: AUTH.student });
  try {
    const page = await ctx.newPage();
    await page.goto("/sinh-vien/nguyen-vong");
    await expect(page.getByRole("heading", { name: "Kết quả phân bổ" })).toBeVisible();
    await expect(page.getByText(/^Lượt \d+\/\d+ · Nhóm ưu tiên: Khóa 2024 · Nhận [0-2]\/2 học phần$/)).toBeVisible();
    expect(await page.getByText(/^Mã kết quả/).locator("code").getAttribute("title")).toBe(digest); // trùng mã ở trang PĐT

    const verify = page.getByRole("region", { name: "Tự kiểm tra bốc thăm" });
    const check = verify.getByRole("button", { name: "Kiểm tra bốc thăm" });
    await waitForHydration(check);
    await verify.locator('input[type="file"]').setInputFiles(RECEIPT);
    await check.click();
    await expect(verify.getByText("Cả 6 bước đều khớp — bốc thăm diễn ra đúng như đã cam kết.")).toBeVisible({ timeout: 30_000 });
    await expect(verify.getByLabel("Khớp", { exact: true })).toHaveCount(6);
    await expect(verify.getByText(/Kiểm theo tệp biên nhận bạn giữ\./)).toBeVisible();

    const received = await page.getByRole("region", { name: "Kết quả phân bổ" }).locator("li").filter({ hasText: /^.*Lớp / }).locator(".font-mono").allTextContents();
    await page.goto("/sinh-vien/thong-bao-ca-nhan");
    await expect(page.getByText(/Kết quả đợt nguyện vọng: nhận [0-2]\/2 học phần/)).toHaveCount(1); // đúng 1 thông báo
    await page.goto("/sinh-vien/thoi-khoa-bieu");
    for (const code of received.filter((c) => /-\d{2}$/.test(c))) await expect(page.getByText(code).first()).toBeVisible();

    const res = await page.request.get(`${periodUrl}/ket-qua.csv`, { maxRedirects: 0 });
    expect(res.status() === 403 || (res.status() >= 300 && res.status() < 400)).toBe(true);
    expect(res.headers()["content-type"] ?? "").not.toContain("text/csv");
  } finally {
    await ctx.close();
  }
});
