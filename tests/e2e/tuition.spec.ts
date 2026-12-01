import { expect, test, type Page } from "@playwright/test";
import { HINTS_KEY, HINTS_OFF_STATE, serializeHints } from "@/lib/guide/hints-storage";
import { AUTH, DEMO, clearLoginAttempts, openDialog, shot, waitForHydration } from "./helpers";
import { consentState, E2E_BASE_URL } from "./storage-state";

/**
 * Gđ 14 — học phí. P1 (T14.01): PĐT nhập đơn giá 1 tín chỉ dạng ô CHỮ ("1.250.000"), SV thấy "Học phí tạm tính" khi
 * chọn lớp. P2 (T14.02, CHỈ ĐỌC): phiếu báo của SV + công nợ của PĐT + CSV. Dữ liệu seed: học kỳ hiện tại 1.000.000 đ/TC,
 * hạn nộp 15/03/2027. Học kỳ thử năm 2090-2091 bị xóa lại (và `e2e-cleanup` dọn nếu lượt trước chết giữa chừng). Ca SV
 * chỉ CHỌN lớp / chỉ ĐỌC → không đổi dữ liệu.
 */

const TEST_YEAR = "2090-2091";
const TEST_CODE = `${TEST_YEAR}-HK1`;
/** SV seed CÓ lớp đã đăng ký (seed cố định) — spec này chỉ ĐỌC phiếu báo của SV đó. */
const PAYER = "2451010003";
const PRIMARY = 'main :is([data-slot="button"], [data-slot="dialog-trigger"])[data-variant="default"]';
const money = (n: number) => `${new Intl.NumberFormat("vi-VN").format(n)} đ`;

test.describe("PĐT: đơn giá 1 tín chỉ", () => {
  test.use({ storageState: AUTH.admin });

  test("E1 gõ 1.250.000 → bảng hiện giá; gõ 1,5 → lỗi ô; bỏ trống → —; xóa", async ({ page }) => {
    await page.goto("/quan-tri/hoc-ky");
    const dialog = await openDialog(page, page.getByRole("button", { name: "Thêm học kỳ" }).first());
    await dialog.getByLabel("Năm học").fill(TEST_YEAR);
    await dialog.getByLabel("Ngày bắt đầu").fill("2090-09-01");
    await dialog.getByLabel("Ngày kết thúc").fill("2091-01-20");
    await dialog.getByLabel("Đơn giá 1 tín chỉ (đồng)").fill("1.250.000");
    await dialog.getByLabel("Hạn nộp học phí").fill("2090-10-15");
    await shot(page, "80-pdt-hoc-ky-don-gia");
    await dialog.getByRole("button", { name: "Thêm học kỳ" }).click();
    await expect(page.getByText("Đã thêm học kỳ")).toBeVisible();

    await page.goto(`/quan-tri/hoc-ky?q=${TEST_YEAR}`);
    const row = page.getByRole("row").filter({ has: page.getByRole("cell", { name: TEST_CODE, exact: true }) });
    await expect(row.getByRole("cell", { name: "1.250.000 đ" })).toBeVisible();

    // Sửa: ô đã điền sẵn "1.250.000" (định dạng) → gõ "1,5" → lỗi NGAY ô, không lưu
    await page.getByRole("button", { name: `Sửa học kỳ ${TEST_CODE}` }).click();
    const edit = page.getByRole("dialog");
    const price = edit.getByLabel("Đơn giá 1 tín chỉ (đồng)");
    await expect(price).toHaveValue("1.250.000");
    await expect(edit.getByLabel("Hạn nộp học phí")).toHaveValue("2090-10-15");
    await price.fill("1,5");
    await edit.getByRole("button", { name: "Lưu thay đổi" }).click();
    await expect(edit.getByText("Chỉ nhập số (vd. 1.250.000).")).toBeVisible();
    await expect(edit).toBeVisible();

    // Bỏ trống đơn giá nhưng còn hạn nộp → lỗi ô hạn nộp; bỏ cả 2 → lưu, bảng "—"
    await price.fill("");
    await edit.getByRole("button", { name: "Lưu thay đổi" }).click();
    await expect(edit.getByText("Nhập đơn giá trước khi đặt hạn nộp học phí.")).toBeVisible();
    await edit.getByLabel("Hạn nộp học phí").fill("");
    await edit.getByRole("button", { name: "Lưu thay đổi" }).click();
    await expect(page.getByText("Đã cập nhật học kỳ")).toBeVisible();
    await expect(row.getByRole("cell", { name: "—", exact: true })).toBeVisible();

    await page.getByRole("button", { name: `Xóa học kỳ ${TEST_CODE}` }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Xóa", exact: true }).click();
    await expect(page.getByText("Đã xóa học kỳ")).toBeVisible();
  });
});

test.describe("SV: học phí tạm tính ở trang đăng ký", () => {
  test.use({ storageState: AUTH.student });

  test("E2 chọn 1 lớp 3 TC → 3 TC × 1.000.000 đ = 3.000.000 đ; bỏ chọn → 0 TC", async ({ page }) => {
    await page.goto("/sinh-vien/dang-ky-hoc-phan");
    const line = page.getByTestId("hoc-phi-tam-tinh");
    await expect(line).toContainText("Học phí tạm tính: 0 TC × 1.000.000 đ = 0 đ (tham khảo)");
    await page.getByRole("button", { name: "Chọn lớp SE3005-02" }).click();
    await expect(line).toContainText("Học phí tạm tính: 3 TC × 1.000.000 đ = 3.000.000 đ (tham khảo)");
    await shot(page, "81-sv-hoc-phi-tam-tinh", { fullPage: false });
    const card = page.locator("li").filter({ hasText: "SE3005-02" }).filter({ has: page.getByRole("button", { name: "Bỏ chọn" }) });
    await card.getByRole("button", { name: "Bỏ chọn" }).click();
    await expect(line).toContainText("Học phí tạm tính: 0 TC × 1.000.000 đ = 0 đ");
  });

  test.describe("375px", () => {
    test.use({ viewport: { width: 375, height: 812 } });

    test("E3 thanh dính đáy: 1 dòng ≈, không tràn ngang, nút Đăng ký bấm được", async ({ page }) => {
      await page.goto("/sinh-vien/dang-ky-hoc-phan");
      await page.getByRole("button", { name: "Chọn lớp SE3005-02" }).click();
      const line = page.getByTestId("hoc-phi-tam-tinh");
      await expect(line.getByText(/^Học phí ≈/)).toBeVisible();
      await expect(line.getByText(/Học phí tạm tính/)).toBeHidden();
      await expect(line).toContainText("3.000.000 đ");
      const lineBox = await line.boundingBox();
      expect(lineBox && lineBox.height).toBeLessThanOrEqual(20); // đúng 1 dòng chữ xs
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      const submit = page.getByRole("button", { name: "Đăng ký 1 lớp" });
      await expect(submit).toBeInViewport();
      await expect(submit).toBeEnabled();
      await shot(page, "82-sv-hoc-phi-375", { fullPage: false });
    });
  });
});

/* ---------------------------------------------------------------- T14.02 — công nợ CHỈ ĐỌC */

async function loginAs(page: Page, username: string) {
  clearLoginAttempts();
  await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [HINTS_KEY, serializeHints(HINTS_OFF_STATE)] as const);
  await page.goto("/dang-nhap");
  const user = page.getByLabel("Mã sinh viên / Mã giảng viên");
  await waitForHydration(user);
  await user.fill(username);
  await page.getByLabel("Mật khẩu", { exact: true }).fill(DEMO.password);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(page).toHaveURL(/\/sinh-vien$/);
}

test.describe("SV: phiếu báo học phí", () => {
  test.use({ storageState: consentState(true, E2E_BASE_URL) });

  test("E4 SV có lớp: bảng học phần, tổng = Σ TC × 1.000.000 đ, hạn nộp, nút In, liên kết tin học phí", async ({ page }) => {
    await loginAs(page, PAYER);
    await page.getByRole("link", { name: "Học phí" }).first().click();
    await expect(page).toHaveURL(/\/sinh-vien\/hoc-phi$/);
    const sheet = page.getByRole("region", { name: "Phiếu báo học phí (tạm tính)" });
    await expect(sheet).toContainText("đơn giá 1.000.000 đ/tín chỉ");
    await expect(sheet).toContainText(/Còn \d+ ngày \(hạn 15\/03\/2027\)/);
    const credits = (await sheet.locator("tbody tr td:nth-child(4)").allInnerTexts()).map(Number);
    expect(credits.length).toBeGreaterThan(0);
    const total = credits.reduce((a, b) => a + b, 0) * 1_000_000;
    await expect(sheet.locator("tfoot")).toContainText(money(total));
    const summary = page.getByRole("definition").filter({ hasText: money(total) });
    await expect(summary.first()).toBeVisible();
    await expect(page.getByRole("button", { name: "In phiếu báo" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Xem thông báo học phí" })).toHaveAttribute("href", "/thong-bao/hoc-phi");
    // P3: đúng 1 nút chính = "Thanh toán … qua VNPay" (chế độ thanh toán đang bật); P2 không có nút chính nào
    const primary = page.locator(PRIMARY).filter({ visible: true });
    await expect(primary).toHaveCount(1);
    await expect(primary).toHaveText(/^Thanh toán .* qua VNPay$/);
    await shot(page, "83-sv-phieu-bao-hoc-phi");

    await page.setViewportSize({ width: 375, height: 812 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await shot(page, "84-sv-phieu-bao-375", { fullPage: false });
  });

  test.describe("chế độ tối", () => {
    test.use({ colorScheme: "dark" });
    // Gđ 15 (red team #14): in ở chế độ tối mà dùng token tối → phiếu nền đen chữ sáng, tốn mực/khó đọc. Bản IN luôn token sáng.
    test("E4c đang ở chế độ TỐI → bản IN phiếu báo vẫn chữ tối trên nền sáng", async ({ page }) => {
      await loginAs(page, PAYER);
      await page.goto("/sinh-vien/hoc-phi");
      await expect(page.locator("html")).toHaveClass(/\bdark\b/);
      const sheet = page.getByRole("region", { name: "Phiếu báo học phí (tạm tính)" });
      await expect(sheet.locator("tfoot")).toBeVisible();
      await page.emulateMedia({ media: "print" });
      const read = () =>
        sheet.evaluate((el) => {
          const solid = (n: Element | null): string => {
            for (; n; n = n.parentElement) {
              const c = getComputedStyle(n).backgroundColor;
              if (!/rgba\(.*,\s*0\)$|transparent/.test(c)) return c;
            }
            return "rgb(255, 255, 255)";
          };
          const cell = el.querySelector("tbody td") ?? el;
          return [getComputedStyle(cell).color, solid(cell)] as const;
        });
      const lum = (c: string) => {
        const [r, g, b] = (c.match(/[\d.]+/g) ?? []).slice(0, 3).map((v) => {
          const x = Number(v) / 255;
          return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      // Gđ 16: hàng bảng v4 có `transition-colors` → ngay sau khi đổi sang "in", màu chữ còn đang chuyển 150 ms (đọc 1 lần thì
      // lúc đạt lúc không — chập chờn từ Gđ 15). Bản in thật không có chuyển động → chờ màu ổn định rồi mới kết luận.
      await expect.poll(async () => lum((await read())[0]), { message: "chữ bản in phải tối" }).toBeLessThan(0.1);
      const [text, bg] = await read();
      expect(lum(bg), `nền bản in ${bg}`).toBeGreaterThan(0.75);
      expect(lum(text), `chữ bản in ${text}`).toBeLessThan(0.1);
    });
  });

  test("E4b SV demo chưa đăng ký lớp nào: trạng thái rỗng, không nút chính, không nút In", async ({ page }) => {
    await loginAs(page, DEMO.student);
    await page.goto("/sinh-vien/hoc-phi");
    await expect(page.getByText("Không có khoản học phí nào phải nộp")).toBeVisible();
    await expect(page.getByRole("button", { name: "In phiếu báo" })).toHaveCount(0);
    await expect(page.locator(PRIMARY).filter({ visible: true })).toHaveCount(0);
  });
});

test.describe("PĐT: công nợ học phí", () => {
  test.use({ storageState: AUTH.admin });

  test("E5 lọc Còn nợ + tìm mã SV + sang trang 2 → lọc + từ khóa giữ nguyên", async ({ page }) => {
    await page.goto("/quan-tri/hoc-phi");
    await expect(page.getByRole("heading", { level: 1, name: "Công nợ học phí" })).toBeVisible();
    const tiles = page.getByRole("definition");
    await expect(tiles.first()).toContainText("đ");
    await page.getByRole("navigation", { name: "Lọc theo tình trạng học phí" }).getByRole("link", { name: /^Còn nợ/ }).click();
    await expect(page).toHaveURL(/loc=con-no/);
    // "2" khớp mọi mã SV → đủ nhiều hàng để có trang 2 (seed: hàng trăm SV có lớp)
    await page.getByRole("searchbox").fill("2");
    await page.getByRole("button", { name: "Lọc", exact: true }).click();
    await expect(page).toHaveURL(/q=2(&|$)/);
    await expect(page).toHaveURL(/loc=con-no/);
    await expect(page.locator("tbody tr").first()).toBeVisible();
    await shot(page, "85-pdt-cong-no");
    await page.getByRole("link", { name: "Trang sau" }).click();
    await expect(page).toHaveURL(/page=2/);
    await expect(page).toHaveURL(/loc=con-no/);
    await expect(page).toHaveURL(/q=2(&|$)/);
    await expect(page.getByRole("searchbox")).toHaveValue("2");
    await expect(page.getByRole("link", { name: /^Còn nợ/ })).toHaveAttribute("aria-current", "page");

    // tìm đúng 1 mã SV
    await page.getByRole("searchbox").fill(PAYER);
    await page.getByRole("button", { name: "Lọc", exact: true }).click();
    await expect(page.locator("tbody tr")).toHaveCount(1);
    await expect(page.locator("tbody tr td").first()).toHaveText(PAYER);
  });

  test("E6 tải CSV: text/csv, BOM, tiêu đề, số hàng = tổng", async ({ page }) => {
    await page.goto("/quan-tri/hoc-phi");
    const allCount = Number(await page.getByRole("link", { name: /^Tất cả/ }).locator("span").innerText());
    const href = await page.getByRole("link", { name: "Tải CSV" }).getAttribute("href");
    expect(href).toMatch(/^\/quan-tri\/hoc-phi\/cong-no\.csv\?hk=[a-f0-9]{24}$/);
    const res = await page.request.get(href!);
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("text/csv");
    expect(res.headers()["cache-control"]).toContain("no-store");
    const body = await res.text();
    expect(body.charCodeAt(0)).toBe(0xfeff);
    const lines = body.trim().split("\r\n");
    expect(lines[0]).toContain("Mã SV,Họ tên,Khóa,Mã ngành,Tín chỉ");
    expect(lines.length - 1).toBe(allCount);
  });
});

test.describe("E7 CSV công nợ: chỉ PĐT", () => {
  test("SV không nhận được CSV", async ({ browser }) => {
    const ctx = await browser.newContext({ storageState: AUTH.student });
    const res = await ctx.request.get("/quan-tri/hoc-phi/cong-no.csv", { maxRedirects: 0 });
    expect(res.status()).not.toBe(200);
    expect(await res.text()).not.toContain("Mã SV,Họ tên");
    await ctx.close();
  });

  test("khách → chuyển về đăng nhập", async ({ browser }) => {
    const ctx = await browser.newContext({ storageState: consentState(true, E2E_BASE_URL) });
    const page = await ctx.newPage();
    await page.goto("/quan-tri/hoc-phi/cong-no.csv");
    await expect(page).toHaveURL(/\/dang-nhap/);
    await ctx.close();
  });
});
