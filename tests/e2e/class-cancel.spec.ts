import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import { HINTS_KEY, HINTS_OFF_STATE, serializeHints } from "@/lib/guide/hints-storage";
import { testkit } from "../../scripts/lib/testkit";
import { audit } from "./a11y-audit";
import { AUTH, clearLoginAttempts, consentState, DEMO, openDialog, shot, waitForHydration } from "./helpers";

/**
 * HỦY LỚP HỌC PHẦN (Gđ 13, T13.02) — trọn vòng trên 5 lớp fixture (`testkit class-cancel-fixture`, CN tiết lạ, học phần
 * chưa có lớp nào, GV ≠ gv001, SV ngoài K2024 KTPM):
 * A đầy 2 SV + 1 chờ (phòng) · B 1 SV (GV, gõ mã) · C + D cùng học phần, mỗi lớp 1 SV < tối thiểu 2 (hàng loạt 2 pha) ·
 * E chỉ đổi trạng thái (thẻ "đang hủy dở" → "Tiếp tục hủy"). Đợt đăng ký được ĐÓNG từ 6′ trước bằng testkit rồi trả lại
 * ở `afterAll` (+ `e2e-cleanup` Python dọn nếu lượt trước chết giữa chừng). Lớp seed KHÔNG bị hủy.
 */

type FixtureClass = { id: string; code: string; course: string; students: string[]; waiting: string[] };
type Fixture = { classes: Record<"A" | "B" | "C" | "D" | "E", FixtureClass> };

// nút chính = Button variant default — KỂ CẢ nút mở hộp thoại (DialogTrigger đè `data-slot` thành "dialog-trigger"; bộ đo cũ bỏ sót)
const PRIMARY = 'main :is([data-slot="button"], [data-slot="dialog-trigger"])[data-variant="default"]';
const PAGE = "/quan-tri/lop-hoc-phan";
let fx: Fixture;

test.describe.configure({ mode: "serial" });

test.beforeAll(() => {
  testkit("preference-undo", "--tag", "e2e"); // thứ tự dọn cố định: nguyện vọng trước (cùng dời đợt trực tiếp)
  testkit("class-cancel-undo", "--tag", "e2e");
  fx = testkit<Fixture>("class-cancel-fixture", "--tag", "e2e");
});
test.afterAll(() => {
  testkit("class-cancel-undo", "--tag", "e2e");
});

const rowOf = (page: Page, code: string) => page.getByRole("row").filter({ hasText: code });
/** Nút "Đóng" ở chân hộp thoại (nút ✕ góc trên cũng tên "Đóng"). */
const closeFooter = (dialog: Locator) => dialog.locator('[data-slot="dialog-footer"]').getByRole("button", { name: "Đóng" }).click();

async function adminPage(browser: Browser, url: string, viewport?: { width: number; height: number }) {
  const ctx = await browser.newContext({ storageState: AUTH.admin, ...(viewport ? { viewport } : {}) });
  const page = await ctx.newPage();
  await page.goto(url);
  return { ctx, page };
}

/** Đăng nhập bằng form như SV thật (phiên E2E dùng chung là SV demo) + tắt gợi ý lần đầu → trang thông báo. */
async function studentNotices(browser: Browser, code: string) {
  clearLoginAttempts();
  const ctx = await browser.newContext({ storageState: consentState(true) });
  await ctx.addInitScript(([key, value]) => localStorage.setItem(key, value), [HINTS_KEY, serializeHints(HINTS_OFF_STATE)] as const);
  const page = await ctx.newPage();
  await page.goto("/dang-nhap");
  const user = page.getByLabel("Mã sinh viên / Mã giảng viên");
  await waitForHydration(user);
  await user.fill(code);
  await page.getByLabel("Mật khẩu", { exact: true }).fill(DEMO.password);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(page).toHaveURL(/\/sinh-vien$/);
  await page.goto("/sinh-vien/thong-bao-ca-nhan");
  return { ctx, page };
}

async function cancelOne(page: Page, code: string, reason: string) {
  const dialog = await openDialog(page, rowOf(page, code).getByRole("button", { name: `Hủy lớp ${code}` }));
  await dialog.getByLabel("Lý do").selectOption({ label: reason });
  const submit = dialog.getByRole("button", { name: "Hủy lớp", exact: true });
  await dialog.getByLabel(`Gõ ${code} để xác nhận`).fill("SAI-MA");
  await expect(submit).toBeDisabled();
  await dialog.getByLabel(`Gõ ${code} để xác nhận`).fill(code.toLowerCase()); // viết thường vẫn khớp
  await expect(submit).toBeEnabled();
  await submit.click();
  await expect(dialog.getByRole("heading", { name: `Đã hủy lớp ${code}` })).toBeVisible({ timeout: 60_000 });
  return dialog;
}

test("E1 — đợt đăng ký đang mở: câu giải thích + nút hủy TẮT", async ({ browser }) => {
  const { ctx, page } = await adminPage(browser, `${PAGE}?q=${fx.classes.B.code}`);
  try {
    await expect(page.getByRole("status").filter({ hasText: "Chưa hủy lớp được" })).toContainText("hủy lớp được từ");
    await expect(page.getByRole("button", { name: `Hủy lớp ${fx.classes.B.code}` })).toBeDisabled();
  } finally {
    await ctx.close();
  }
  testkit("class-cancel-close", "--tag", "e2e");
});

test("E2 + E3 — hủy lớp B (GV không dạy được, gõ mã) → 'Đã hủy' + lý do + 'bởi'; SV của B nhận thông báo", async ({ browser }) => {
  const b = fx.classes.B;
  const { ctx, page } = await adminPage(browser, `${PAGE}?q=${b.code}`);
  try {
    await expect(page.getByRole("status").filter({ hasText: "Chưa hủy lớp được" })).toHaveCount(0);
    const dialog = await cancelOne(page, b.code, "Giảng viên không thể giảng dạy");
    await closeFooter(dialog);
    const row = rowOf(page, b.code);
    await expect(row.getByText("Đã hủy", { exact: true })).toBeVisible();
    await expect(row.getByTestId("cancel-info")).toContainText("Giảng viên không thể giảng dạy");
    await expect(row.getByTestId("cancel-info")).toContainText(`bởi ${DEMO.admin}`);
    await expect(row.getByRole("button", { name: /Sửa lớp|Hủy lớp|Xóa lớp|Tiếp tục hủy/ })).toHaveCount(0);
  } finally {
    await ctx.close();
  }
  const sv = await studentNotices(browser, b.students[0]);
  try {
    const item = sv.page.getByRole("listitem").filter({ hasText: `Lớp ${b.code} đã bị hủy` });
    await expect(item).toBeVisible();
    await expect(item).toContainText(/Hiện chưa có lớp khác còn chỗ\.|Lớp khác còn chỗ:/);
    await expect(item).toContainText("Lý do: Giảng viên không thể giảng dạy.");
    await shot(sv.page, "70-huy-lop-thong-bao-sv");
    await sv.page.goto("/sinh-vien/thoi-khoa-bieu");
    await expect(sv.page.getByText(b.code)).toHaveCount(0);
  } finally {
    await sv.ctx.close();
  }
});

test("E4 — hủy lớp A (đầy + 1 chờ, không bố trí được phòng) → người chờ nhận 'bạn đang chờ đã bị hủy'", async ({ browser }) => {
  const a = fx.classes.A;
  const { ctx, page } = await adminPage(browser, `${PAGE}?q=${a.code}`);
  try {
    await expect(rowOf(page, a.code)).toContainText("1 SV đang chờ");
    const dialog = await cancelOne(page, a.code, "Không bố trí được phòng học");
    await expect(dialog).toContainText("gỡ 1 người khỏi danh sách chờ");
    await closeFooter(dialog);
    await expect(rowOf(page, a.code).getByText("Đã hủy", { exact: true })).toBeVisible();
  } finally {
    await ctx.close();
  }
  const sv = await studentNotices(browser, a.waiting[0]);
  try {
    await expect(sv.page.getByRole("listitem").filter({ hasText: `Lớp ${a.code} bạn đang chờ đã bị hủy` })).toContainText("Không bố trí được phòng học");
  } finally {
    await sv.ctx.close();
  }
});

test("E5 — hủy hàng loạt C + D (2 pha): mặc định 0 chọn → cảnh báo hủy hết lớp của học phần → gõ 2 → kết quả giữ nguyên", async ({ browser }) => {
  const { C: c, D: d } = fx.classes;
  const { ctx, page } = await adminPage(browser, `${PAGE}?loc=duoi-toi-thieu&q=${c.course}`);
  try {
    await expect(page.getByRole("link", { name: "Dưới tối thiểu" })).toHaveAttribute("aria-current", "page");
    const dialog = await openDialog(page, page.getByRole("button", { name: "Hủy lớp dưới tối thiểu…" }));
    const run = dialog.getByRole("button", { name: /^Hủy (\d+ )?lớp$/ });
    await expect(dialog.getByRole("checkbox", { checked: true })).toHaveCount(0);
    await expect(run).toBeDisabled();
    await dialog.getByRole("checkbox").nth(0).check();
    await dialog.getByRole("checkbox").nth(1).check();
    await expect(dialog.getByRole("alert")).toContainText(`hủy hết lớp của học phần ${c.course}`);
    await expect(dialog.getByText("2 lớp · 2 sinh viên bị hủy đăng ký")).toBeVisible();
    await dialog.getByLabel("Gõ 2 để xác nhận").fill("3");
    await expect(run).toBeDisabled();
    await dialog.getByLabel("Gõ 2 để xác nhận").fill("2");
    await shot(page, "70-huy-lop-hang-loat", { fullPage: false });
    await run.click();
    await expect(dialog.getByRole("heading", { name: "Kết quả hủy hàng loạt" })).toBeVisible({ timeout: 90_000 });
    await expect(dialog.getByText("2 lớp đã hủy · 0 bỏ qua · 0 còn dở")).toBeVisible();
    await page.waitForTimeout(1_000); // trang KHÔNG tự làm mới giữa chừng → bảng kết quả còn nguyên (RT8)
    await expect(dialog.getByRole("heading", { name: "Kết quả hủy hàng loạt" })).toBeVisible();
    // danh sách PHÍA SAU hộp thoại vẫn là ảnh lúc mở (chưa làm mới) — action có `revalidatePath` thì C, D đã biến mất
    // (CSS locator: nền đang `inert` nên getByRole không thấy)
    await expect(page.locator("tbody tr", { hasText: c.code })).toHaveCount(1);
    await closeFooter(dialog);
    await expect(page.getByText(`Không tìm thấy lớp cho “${c.course}”`)).toBeVisible(); // đã làm mới khi đóng
  } finally {
    await ctx.close();
  }
  const sv = await studentNotices(browser, d.students[0]);
  try {
    const item = sv.page.getByRole("listitem").filter({ hasText: `Lớp ${d.code} đã bị hủy` });
    await expect(item).toContainText("Hiện chưa có lớp khác còn chỗ.");
    await expect(item).not.toContainText(c.code); // 2 pha: lớp cùng lô không được gợi ý làm "lớp thay thế"
  } finally {
    await sv.ctx.close();
  }
});

test("E6 — 1 nút chính · lọc Đã hủy · phân trang giữ bộ lọc", async ({ browser }) => {
  const { ctx, page } = await adminPage(browser, `${PAGE}?loc=da-huy&q=ZZKHONGCO`);
  try {
    await expect(page.getByText("Không tìm thấy lớp cho “ZZKHONGCO”")).toBeVisible();
    await expect(page.locator(PRIMARY)).toHaveCount(1);
    await page.goto(`${PAGE}?loc=duoi-toi-thieu`); // seed: 27 lớp dưới tối thiểu > 20 / trang
    await expect(page.locator(PRIMARY)).toHaveCount(1);
    await expect(page.getByRole("link", { name: "Trang sau" })).toHaveAttribute("href", /loc=duoi-toi-thieu/);
    await page.goto(`${PAGE}?loc=duoi-toi-thieu&page=2`);
    await expect(page.locator(PRIMARY)).toHaveCount(1);
    await expect(page.getByRole("row").filter({ hasText: "Đã hủy" })).toHaveCount(0); // lọc dưới tối thiểu chỉ lớp còn mở
  } finally {
    await ctx.close();
  }
});

test("E7 — bảng điều khiển: 'Xem và hủy lớp' + thẻ 'đang hủy dở' → Tiếp tục hủy → hết", async ({ browser }) => {
  const e = fx.classes.E;
  const { ctx, page } = await adminPage(browser, "/quan-tri");
  try {
    await expect(page.getByRole("link", { name: "Xem và hủy lớp" })).toHaveAttribute("href", /loc=duoi-toi-thieu/);
    await expect(page.getByRole("link", { name: /lớp đang hủy dở/ })).toHaveCount(0);
    testkit("class-cancel-pending", "--tag", "e2e");
    await page.reload();
    const card = page.getByRole("link", { name: /1 lớp đang hủy dở/ });
    await expect(card).toContainText(e.code);
    await expect(page.locator(PRIMARY)).toHaveCount(0); // bảng điều khiển vẫn 0 nút chính
    await card.click();
    await expect(page).toHaveURL(/loc=da-huy/);
    const dialog = await openDialog(page, rowOf(page, e.code).getByRole("button", { name: `Tiếp tục hủy lớp ${e.code}` }));
    await dialog.getByRole("button", { name: "Tiếp tục hủy" }).click();
    await expect(dialog.getByRole("heading", { name: `Đã hủy lớp ${e.code}` })).toBeVisible({ timeout: 60_000 });
    await closeFooter(dialog);
    await expect(rowOf(page, e.code).getByRole("button", { name: /Tiếp tục hủy/ })).toHaveCount(0);
    await page.goto("/quan-tri");
    await expect(page.getByRole("link", { name: /lớp đang hủy dở/ })).toHaveCount(0);
  } finally {
    await ctx.close();
  }
});

test("E8 + E9 — điện thoại 375px: 2 hộp thoại không cuộn ngang; a11y trang lọc + hộp thoại", async ({ browser }) => {
  const { ctx, page } = await adminPage(browser, `${PAGE}?loc=duoi-toi-thieu`, { width: 375, height: 800 });
  try {
    const noScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    // hộp thoại modal làm nền `inert` → luật "đúng 1 h1 hiện" không áp dụng; nhãn ô / tên nút / id trùng vẫn kiểm
    const auditDialog = async () => (await audit(page)).filter((i) => i.rule !== "1 thẻ h1");
    await expect(page.getByRole("heading", { level: 1, name: "Lớp học phần" })).toBeVisible(); // nội dung thật, không phải khung tải
    await expect(page.getByRole("button", { name: "Hủy lớp dưới tối thiểu…" })).toBeEnabled();
    expect(await noScroll()).toBe(true);
    expect(await audit(page)).toEqual([]);
    const bulk = await openDialog(page, page.getByRole("button", { name: "Hủy lớp dưới tối thiểu…" }));
    expect(await noScroll()).toBe(true);
    expect(await auditDialog()).toEqual([]);
    await bulk.getByRole("button", { name: "Không hủy" }).click();
    await expect(bulk).toBeHidden();
    const first = page.getByRole("button", { name: /^Hủy lớp [A-Z]/ }).first();
    const one = await openDialog(page, first);
    expect(await noScroll()).toBe(true);
    expect(await auditDialog()).toEqual([]);
    await one.getByRole("button", { name: "Không hủy" }).click();
  } finally {
    await ctx.close();
  }
});

test("E10 — dọn fixture: không lớp seed nào bị hủy, đợt trả lại (nút hủy tắt lại)", async ({ browser }) => {
  testkit("class-cancel-undo", "--tag", "e2e");
  const { ctx, page } = await adminPage(browser, `${PAGE}?loc=da-huy`);
  try {
    await expect(page.getByText("Chưa có lớp nào bị hủy")).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Chưa hủy lớp được" })).toBeVisible();
  } finally {
    await ctx.close();
  }
});
