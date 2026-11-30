import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { HINTS_KEY } from "@/lib/guide/hints-storage";
import { COOKIE_REGISTRY, THEME_KEY } from "@/lib/privacy/registry";
import { ROLE_COOKIE, SESSION_COOKIE } from "@/lib/session-cookies";
import { assistantConsent, assistantReset, AUTH, clearLoginAttempts, consentState, DEMO, shot, waitForHydration, withConsent } from "./helpers";

/**
 * HỢP ĐỒNG COOKIE (Giai đoạn 9) — danh mục `COOKIE_REGISTRY` phải khớp ĐÚNG những gì trình duyệt thật lưu.
 * T9.01: đo thời hạn cookie thật (đăng nhập qua form + lượt đi qua proxy) trước khi chốt chữ trong danh mục.
 * T9.04: phần "Khách" CHỈ ĐỌC → chạy được trên tên miền thật: `E2E_BASE_URL=https://… npx playwright test privacy.spec -g Khách --no-deps` (`--no-deps`: KHÔNG chạy project đăng nhập "setup"; tên miền không phải localhost → cấu hình tự bỏ dọn DB + tự bật server).
 */

const PUBLIC_PAGES = ["/", "/thong-bao", "/chuong-trinh-dao-tao", "/huong-dan", "/quyen-rieng-tu", "/dieu-khoan", "/dang-nhap", "/quen-mat-khau"];

/** Mọi khóa của Web Storage (localStorage + sessionStorage) trên trang hiện tại. */
const storageKeys = (page: Page) =>
  page.evaluate(() => ({ local: Object.keys(localStorage).sort(), session: Object.keys(sessionStorage).sort() }));

test.describe("Hợp đồng cookie — Khách (chỉ đọc)", () => {
  test("khách đã quyết, đi 8 trang công khai: 0 cookie; Web Storage chỉ có ntt.consent", async ({ page, context }) => {
    for (const path of PUBLIC_PAGES) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      expect(await context.cookies(), `${path}: không cookie nào`).toEqual([]);
      expect(await storageKeys(page), path).toEqual({ local: ["ntt.consent"], session: [] });
    }
  });

  test("/quyen-rieng-tu: mỗi mục danh mục đúng 1 dòng; có 'Máy chủ lưu gì'; nút 'Cài đặt cookie' mở hộp thoại", async ({ page }) => {
    await page.goto("/quyen-rieng-tu");
    await expect(page.getByRole("heading", { level: 1, name: "Quyền riêng tư & cookie" })).toBeVisible();
    const table = page.getByRole("table", { name: /Trên trình duyệt của bạn/ });
    await expect(table.getByRole("columnheader")).toHaveText(["Tên", "Loại", "Nhóm", "Mục đích", "Thời hạn"]);
    await expect(table.getByRole("row")).toHaveCount(COOKIE_REGISTRY.length + 1);
    // lọc theo Ô TÊN chính xác (chữ "lt_session" còn xuất hiện trong cột thời hạn của lt_role)
    for (const e of COOKIE_REGISTRY) {
      await expect(table.getByRole("row").filter({ has: page.getByRole("cell", { name: e.name, exact: true }) }), e.name).toHaveCount(1);
    }
    await expect(page.getByRole("heading", { name: "Máy chủ lưu gì" })).toBeVisible();
    await expect(page.getByText(/không quảng cáo/i).first()).toBeVisible();
    await expect(page.getByText(/tuân thủ/i)).toHaveCount(0); // chỉ mô tả sự thật đã đo, không tuyên bố pháp lý
    // Gđ 10: dữ liệu đi Google khi dùng Trợ lý AI — nói đúng sự thật của gói miễn phí
    const ai = page.getByRole("region", { name: "Trợ lý AI" });
    await expect(page.locator("#tro-ly-ai")).toHaveText("Trợ lý AI");
    for (const fact of ["gói miễn phí", "có thể đọc", "180 ngày", "18 tuổi", "KHÔNG có tên giảng viên"]) {
      await expect(ai.getByText(fact).first(), fact).toBeVisible();
    }
    await expect(page.getByText("không chia sẻ dữ liệu cho bên nào")).toHaveCount(0);
    // T11.04: bật quên mật khẩu → có trường hợp thứ 2 (Gmail); tên miền thật để tắt → câu cũ. Ở máy kiểm thử tính năng luôn BẬT.
    await expect(page.getByText(/Chỉ gửi cho Google (trong 2 trường hợp|khi bạn dùng Trợ lý AI)/)).toBeVisible();
    if (!process.env.E2E_BASE_URL || /localhost/.test(process.env.E2E_BASE_URL)) {
      await expect(page.getByText(/trong 2 trường hợp: khi bạn dùng Trợ lý AI.*Gmail của Google/)).toBeVisible();
      await expect(page.getByText(/tự xóa sau khoảng 20 phút/)).toBeVisible();
    }
    const open = page.getByRole("main").getByRole("button", { name: "Cài đặt cookie" });
    await waitForHydration(open);
    await open.click();
    await expect(page.getByRole("dialog", { name: "Cài đặt cookie" })).toBeVisible();
  });

  test("liên kết 'Quyền riêng tư & cookie' ở chân trang công khai + dưới form đăng nhập", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("contentinfo").getByRole("link", { name: "Quyền riêng tư & cookie" })).toHaveAttribute("href", "/quyen-rieng-tu");
    await page.goto("/dang-nhap");
    await expect(page.getByRole("main").getByRole("link", { name: "Quyền riêng tư & cookie" })).toHaveAttribute("href", "/quyen-rieng-tu");
  });
});

test.describe("Hợp đồng cookie — trang (ảnh)", () => {
  test.use({ storageState: consentState(true) });
  test("ảnh trang máy tính + tối", async ({ browser }) => {
    for (const colorScheme of ["light", "dark"] as const) {
      const context = await browser.newContext({ colorScheme });
      const page = await context.newPage();
      await page.goto("/quyen-rieng-tu");
      await expect(page.getByRole("heading", { name: "Máy chủ lưu gì" })).toBeVisible();
      await shot(page, `g9-trang-quyen-rieng-tu${colorScheme === "dark" ? "-toi" : ""}`);
      await context.close();
    }
  });
});

test.describe("Hợp đồng cookie — đủ mọi thứ trình duyệt lưu", () => {
  test("chấp nhận tất cả + đăng nhập + đổi sáng/tối + gặp 1 gợi ý → tên cookie ∪ khóa = ĐÚNG danh mục", async ({ browser }) => {
    const state = withConsent(AUTH.student, true);
    // bỏ "tắt gợi ý" của auth.setup → gợi ý trang đăng ký hiện, đóng = ghi ntt.hints
    const origins = state.origins.map((o) => ({ ...o, localStorage: o.localStorage.filter((x) => x.name !== HINTS_KEY) }));
    const context = await browser.newContext({ storageState: { cookies: state.cookies, origins } });
    try {
      const page = await context.newPage();
      await page.goto("/sinh-vien/dang-ky-hoc-phan");
      const hint = page.getByRole("dialog", { name: "Gợi ý" });
      await expect(hint).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(hint).toBeHidden();
      const toggle = page.getByRole("button", { name: "Chuyển chế độ sáng/tối" }).first();
      await waitForHydration(toggle);
      await toggle.click();
      await expect.poll(() => page.evaluate((k) => localStorage.getItem(k), THEME_KEY)).not.toBeNull();
      // Gđ 10: dùng Trợ lý AI (AI giả) — lịch sử ở MÁY CHỦ, không thêm cookie / khóa trình duyệt nào
      assistantReset();
      assistantConsent();
      await page.goto("/sinh-vien/tro-ly");
      const box = page.getByRole("textbox", { name: "Câu hỏi cho Trợ lý AI" });
      await waitForHydration(box);
      await box.fill("Xin chào");
      await box.press("Enter");
      await expect(page.locator('[data-role="assistant"]').last()).toHaveAttribute("data-status", "done", { timeout: 20_000 });
      const { local, session } = await storageKeys(page);
      expect(local).toEqual(["ntt.consent", HINTS_KEY, THEME_KEY].sort());
      expect(session, "không dùng sessionStorage").toEqual([]);
      const cookies = (await context.cookies()).map((c) => c.name).sort();
      expect([...cookies, ...local].sort(), "không thừa, không thiếu so với danh mục").toEqual(COOKIE_REGISTRY.map((e) => e.name).sort());
      for (const name of local) expect(COOKIE_REGISTRY.find((e) => e.name === name)?.kind).toBe("localStorage");
    } finally {
      await context.close();
    }
  });
});

const DAY = 24 * 60 * 60;

async function loginStudent(context: BrowserContext) {
  const page = await context.newPage();
  await page.goto("/dang-nhap");
  const username = page.getByLabel("Mã sinh viên / Mã giảng viên");
  await waitForHydration(username);
  await username.fill(DEMO.student);
  await page.getByLabel("Mật khẩu", { exact: true }).fill(DEMO.password);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(page).toHaveURL(/\/sinh-vien$/);
  return page;
}

test.describe("Hợp đồng cookie — đăng nhập", () => {
  test("đăng nhập: đúng 2 cookie httpOnly + SameSite=Lax, hạn ≈ 7 ngày; qua proxy thì lt_role thành cookie phiên", async ({ browser }) => {
    clearLoginAttempts();
    const context = await browser.newContext();
    try {
      const page = await loginStudent(context);
      const now = Date.now() / 1000;
      const cookies = await context.cookies();
      expect(cookies.map((c) => c.name).sort()).toEqual([ROLE_COOKIE, SESSION_COOKIE].sort());
      for (const c of cookies) {
        expect(c.httpOnly, `${c.name} httpOnly`).toBe(true);
        expect(c.sameSite, `${c.name} SameSite`).toBe("Lax");
        expect(c.path).toBe("/");
        expect(Math.abs(c.expires - (now + 7 * DAY)), `${c.name} hạn 7 ngày (± 2 phút)`).toBeLessThan(120);
      }
      // Mỗi cookie thật đều có trong danh mục, đúng loại + nhóm
      for (const c of cookies) {
        const entry = COOKIE_REGISTRY.find((e) => e.name === c.name);
        expect(entry, `${c.name} có trong danh mục`).toBeDefined();
        expect(entry!.kind).toBe("cookie");
        expect(entry!.category).toBe("essential");
      }

      // Đã đăng nhập mà mở /dang-nhap → proxy chuyển về khu vực + GHI LẠI lt_role (không `expires` → cookie phiên)
      await page.goto("/dang-nhap");
      await expect(page).toHaveURL(/\/sinh-vien$/);
      const after = await context.cookies();
      const role = after.find((c) => c.name === ROLE_COOKIE)!;
      const session = after.find((c) => c.name === SESSION_COOKIE)!;
      expect(role.expires, "lt_role ghi lại bởi proxy = cookie phiên trình duyệt").toBe(-1);
      expect(role.httpOnly).toBe(true);
      expect(role.sameSite).toBe("Lax");
      expect(Math.abs(session.expires - (now + 7 * DAY))).toBeLessThan(120);
      expect(COOKIE_REGISTRY.find((e) => e.name === ROLE_COOKIE)!.duration).toMatch(/đóng trình duyệt/);
    } finally {
      await context.close();
    }
  });
});
