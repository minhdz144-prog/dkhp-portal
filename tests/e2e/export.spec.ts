import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { AUTH, DEMO, shot } from "./helpers";

/** XUẤT DỮ LIỆU (T4.05 lịch .ics + in TKB · T4.06 CSV · T11.02 tải dữ liệu của tôi). Chỉ đọc — không thay đổi dữ liệu demo. */

/** T11.02 — trần 3 lần/ngày: `e2e-cleanup` xóa bộ đếm của SV demo trước mỗi lượt chạy, các ca dưới dùng đúng 3 lần rồi bị chặn. */
test.describe("Tải dữ liệu của tôi", () => {
  test.describe.configure({ mode: "serial" });
  test.use({ storageState: AUTH.student });

  test("SV bấm nút → tệp JSON đúng tên, có mã của mình, đọc được, không id nội bộ", async ({ page }) => {
    await page.goto("/sinh-vien/tai-khoan");
    const button = page.getByRole("button", { name: "Tải dữ liệu của tôi" });
    await shot(page, "g11-tai-khoan-du-lieu");
    const [download] = await Promise.all([page.waitForEvent("download"), button.click()]);
    expect(download.suggestedFilename()).toMatch(new RegExp(`^ntt-site-${DEMO.student}-\\d{8}\\.json$`));
    const raw = await readFile((await download.path())!, "utf8");
    expect(raw.startsWith("{\n  \"meta\"")).toBe(true); // thụt lề 2, không BOM
    const data = JSON.parse(raw) as { profile: Record<string, string>; grades: { semesters: unknown[] } };
    expect(data.profile).toMatchObject({ studentCode: DEMO.student, role: "Sinh viên" });
    expect(data.profile.major).toContain("Kỹ thuật phần mềm"); // tiếng Việt đúng dấu
    expect(data.grades.semesters.length).toBeGreaterThan(0);
    expect(raw).not.toMatch(/"_?id"|[0-9a-f]{24}|\.local"|password|tokenHash/i);
    await expect(page, "vẫn ở trang Tài khoản").toHaveURL(/\/sinh-vien\/tai-khoan$/);
  });

  test("phản hồi: attachment + private no-store; Origin lạ bị chặn; GET không xuất dữ liệu", async ({ page, baseURL }) => {
    const url = "/sinh-vien/tai-khoan/du-lieu";
    const ok = await page.request.post(url, { headers: { origin: new URL(baseURL!).origin } });
    expect(ok.status()).toBe(200);
    expect(ok.headers()["content-disposition"]).toContain("attachment");
    expect(ok.headers()["cache-control"]).toContain("no-store");
    const evil = await page.request.post(url, { headers: { origin: "https://evil.example" } });
    expect(evil.status()).toBe(403);
    expect(evil.headers()["content-type"]).toContain("text/plain");
    const get = await page.request.get(url, { maxRedirects: 0 });
    expect(get.status()).toBeGreaterThanOrEqual(300);
    expect(get.headers()["content-type"] ?? "").not.toContain("application/json");
  });

  test("React chưa chạy (gói JS không tải được) vẫn tải được; lần thứ 4 trong ngày → trang chữ, không phải tệp", async ({ browser }) => {
    // Không dùng `javaScriptEnabled: false`: nội dung trang khu vực stream sau <Suspense>, cần script nội tuyến mới hiện (giới hạn
    // có từ trước của MỌI trang sau đăng nhập) → chặn gói JS của Next: nội dung hiện, React không bao giờ hydrate.
    const context = await browser.newContext({ storageState: AUTH.student });
    try {
      await context.route("**/_next/static/**/*.js*", (route) => route.abort());
      const page = await context.newPage();
      await page.goto("/sinh-vien/tai-khoan");
      const button = page.getByRole("button", { name: "Tải dữ liệu của tôi" });
      const [download] = await Promise.all([page.waitForEvent("download"), button.click()]);
      expect(download.suggestedFilename()).toMatch(/\.json$/);
      await button.click();
      await expect(page.getByText("Bạn đã tải dữ liệu 3 lần hôm nay")).toBeVisible();
    } finally {
      await context.close();
    }
  });
});

for (const role of ["lecturer", "admin"] as const) {
  test(`${role} gọi thẳng URL tải dữ liệu của SV → chuyển hướng hoặc 403, không bao giờ là JSON`, async ({ browser, baseURL }) => {
    const context = await browser.newContext({ storageState: AUTH[role] });
    try {
      const res = await context.request.post("/sinh-vien/tai-khoan/du-lieu", { maxRedirects: 0, headers: { origin: new URL(baseURL!).origin } });
      expect([303, 307, 308, 403]).toContain(res.status());
      expect(res.headers()["content-type"] ?? "").not.toContain("application/json");
    } finally {
      await context.close();
    }
  });
}

test("chưa đăng nhập → không có tệp dữ liệu", async ({ request, baseURL }) => {
  const res = await request.post("/sinh-vien/tai-khoan/du-lieu", { maxRedirects: 0, headers: { origin: new URL(baseURL!).origin } });
  expect(res.status()).not.toBe(200);
  expect(res.headers()["content-type"] ?? "").not.toContain("application/json");
});

test.describe("Lịch dạy GV: tải .ics + in", () => {
  test.use({ storageState: AUTH.lecturer });

  test("tải lịch .ics → tệp iCalendar hợp lệ, có sự kiện, giờ theo bảng tiết NTTU", async ({ page }) => {
    await page.goto("/giang-vien/lich-day");
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: /Thêm vào lịch/ }).click()]);
    expect(download.suggestedFilename()).toMatch(/^lich-day-.+\.ics$/);
    const ics = await readFile((await download.path())!, "utf8");
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("TZID:Asia/Ho_Chi_Minh");
    expect((ics.match(/BEGIN:VEVENT/g) ?? []).length).toBeGreaterThan(0);
    // mọi giờ bắt đầu phải là giờ bắt đầu của 1 tiết trong bảng NTTU
    const starts = [...ics.matchAll(/DTSTART;TZID=Asia\/Ho_Chi_Minh:\d{8}T(\d{4})00/g)].map((m) => m[1]);
    const nttu = ["0700", "0750", "0840", "0940", "1030", "1120", "1300", "1350", "1440", "1540", "1630", "1720", "1815", "1905", "2005", "2055"];
    expect(starts.length).toBeGreaterThan(0);
    for (const s of starts) expect(nttu).toContain(s);
  });

  test("chế độ in: ẩn khung trang, lưới tuần vẫn hiện", async ({ page }) => {
    await page.goto("/giang-vien/lich-day");
    await page.emulateMedia({ media: "print" });
    await expect(page.getByRole("navigation", { name: "Menu khu vực" })).toBeHidden();
    await expect(page.getByRole("button", { name: "In TKB" })).toBeHidden();
    await expect(page.getByRole("table", { name: "Thời khóa biểu tuần" })).toBeVisible();
    await shot(page, "23-gv-lich-day-ban-in");
  });

  test("GV gọi thẳng lịch của SV → không nhận được dữ liệu (sai vai trò)", async ({ page }) => {
    const res = await page.request.get("/sinh-vien/thoi-khoa-bieu/lich.ics", { maxRedirects: 0 });
    expect(res.headers()["content-type"] ?? "").not.toContain("text/calendar");
  });
});

test("chưa đăng nhập → không tải được lịch", async ({ request }) => {
  const res = await request.get("/sinh-vien/thoi-khoa-bieu/lich.ics", { maxRedirects: 0 });
  expect(res.status()).not.toBe(200);
  expect(res.headers()["content-type"] ?? "").not.toContain("text/calendar");
});

test.describe("Xuất CSV danh sách lớp (T4.06)", () => {
  test("GV tải CSV lớp của mình → BOM UTF-8, tiêu đề, có MSSV", async ({ browser }) => {
    const ctx = await browser.newContext({ storageState: AUTH.lecturer });
    const page = await ctx.newPage();
    await page.goto("/giang-vien/lop-hoc-phan");
    await page.locator('a[href^="/giang-vien/lop-hoc-phan/"]').first().click();
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: /^Xuất CSV/ }).click()]);
    expect(download.suggestedFilename()).toMatch(/-danh-sach\.csv$/);
    const csv = await readFile((await download.path())!, "utf8");
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain("STT,MSSV,Họ và tên");
    expect(csv).toContain("Chuyên cần (10%)");
    expect(csv).toMatch(/\r\n1,\d{10},/);
    await ctx.close();
  });

  test("IDOR: GV gọi URL CSV lớp của GV khác → 404; PĐT tải được", async ({ browser }) => {
    // PĐT: lấy id các lớp có sinh viên (link tải CSV trong trang quản trị)
    const adminCtx = await browser.newContext({ storageState: AUTH.admin });
    const adminPage = await adminCtx.newPage();
    await adminPage.goto("/quan-tri/lop-hoc-phan");
    const adminLinks = await adminPage.locator('a[href$="/danh-sach.csv"]').evaluateAll((els) => els.map((e) => e.getAttribute("href")!));
    expect(adminLinks.length).toBeGreaterThan(0);
    const adminRes = await adminPage.request.get(adminLinks[0]);
    expect(adminRes.status()).toBe(200);
    expect(adminRes.headers()["content-type"]).toContain("text/csv");

    // GV: lớp của chính mình
    const gvCtx = await browser.newContext({ storageState: AUTH.lecturer });
    const gvPage = await gvCtx.newPage();
    await gvPage.goto("/giang-vien/lop-hoc-phan");
    const ownIds = await gvPage.locator('a[href^="/giang-vien/lop-hoc-phan/"]').evaluateAll((els) => els.map((e) => e.getAttribute("href")!.split("/").pop()!));
    const foreignId = adminLinks.map((h) => h.split("/")[3]).find((id) => !ownIds.includes(id));
    expect(foreignId, "cần ít nhất 1 lớp của GV khác").toBeTruthy();
    const res = await gvPage.request.get(`/giang-vien/lop-hoc-phan/${foreignId}/danh-sach.csv`);
    expect(res.status()).toBe(404);
    expect(res.headers()["content-type"] ?? "").not.toContain("text/csv");
    await adminCtx.close();
    await gvCtx.close();
  });
});
