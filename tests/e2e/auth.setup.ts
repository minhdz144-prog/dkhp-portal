import { expect, test as setup } from "@playwright/test";
import { HINTS_KEY, HINTS_OFF_STATE, serializeHints } from "@/lib/guide/hints-storage";
import { CONSENT_KEY } from "@/lib/privacy/registry";
import { AUTH, DEMO, shot, waitForHydration } from "./helpers";

/**
 * Đăng nhập QUA GIAO DIỆN (kiểm thử luôn form đăng nhập) cho 3 vai trò, lưu phiên để các kịch bản sau dùng lại.
 * Mỗi vai trò đăng nhập đúng 1 lần → không chạm giới hạn 10 lần/phút/IP.
 */
const roles = [
  { key: "student", username: DEMO.student, home: /\/sinh-vien$/ },
  { key: "lecturer", username: DEMO.lecturer, home: /\/giang-vien$/ },
  { key: "admin", username: DEMO.admin, home: /\/quan-tri$/ },
] as const;

setup("form đăng nhập báo lỗi khi sai mật khẩu", async ({ page }) => {
  await page.goto("/dang-nhap");
  // T7.07: không còn hộp "Tài khoản demo"/cảnh báo vàng; giữ 1 dòng nhắc dưới nút Đăng nhập (không dùng mật khẩu của trường)
  await expect(page.getByText("Dùng tài khoản Ntt.site được cấp, không dùng mật khẩu cổng của trường.")).toBeVisible();
  await expect(page.getByText(/tài khoản demo/i)).toHaveCount(0);
  await waitForHydration(page.getByLabel("Mã sinh viên / Mã giảng viên"));
  await page.getByLabel("Mã sinh viên / Mã giảng viên").fill("2451010099");
  await page.getByLabel("Mật khẩu", { exact: true }).fill("sai-mat-khau");
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  // (Next có sẵn 1 phần tử role=alert ẩn để thông báo chuyển trang → lọc theo nội dung)
  await expect(page.getByRole("alert").filter({ hasText: "chưa đúng" })).toBeVisible();
  await shot(page, "00-dang-nhap-sai");
});

for (const r of roles) {
  setup(`đăng nhập ${r.key}`, async ({ page }) => {
    await page.goto("/dang-nhap");
    // Gõ tay như người dùng thật (T7.07 bỏ hộp tài khoản demo bấm-để-điền)
    const username = page.getByLabel("Mã sinh viên / Mã giảng viên");
    await waitForHydration(username);
    await username.fill(r.username);
    await page.getByLabel("Mật khẩu", { exact: true }).fill(DEMO.password);
    await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
    await expect(page).toHaveURL(r.home);
    await expect(page.getByText("Xin chào").first()).toBeVisible();
    // T8.04: TẮT gợi ý lần đầu cho mọi spec dùng phiên này (spec cũ không biết popup "Gợi ý"); hints.spec tự bật lại.
    // Ghi đúng lược đồ (KHÔNG ghi "1") — cùng hàm với component + bộ quay video.
    await page.evaluate(([key, value]) => localStorage.setItem(key, value), [HINTS_KEY, serializeHints(HINTS_OFF_STATE)] as const);
    // T9.01: ngữ cảnh setup đã có bản ghi đồng ý (playwright.config.ts) → tệp phiên mang theo, spec cũ không thấy banner
    expect(await page.evaluate((key) => localStorage.getItem(key), CONSENT_KEY), "thiếu ntt.consent trong ngữ cảnh setup").not.toBeNull();
    await page.context().storageState({ path: AUTH[r.key] });
  });
}
