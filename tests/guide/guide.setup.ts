import fs from "node:fs/promises";
import { expect, test as setup } from "@playwright/test";
import { DEMO, waitForHydration } from "../e2e/helpers";
import { HINTS_KEY, HINTS_OFF_STATE, serializeHints } from "../../src/lib/guide/hints-storage";
import { GUIDE_AUTH } from "./recorder";

/**
 * Đăng nhập 3 vai trò cho bộ quay video (RT9: KHÔNG có lần đăng nhập sai cố ý như `auth.setup.ts` → 3 lần + 2 take
 * "Đăng nhập" = 5 lần, dưới giới hạn 10 lần/phút/IP; script bọc seed trước nên `login_attempts` luôn sạch).
 * Gợi ý lần đầu ghi trạng thái TẮT trước khi lưu phiên → video không bao giờ thấy popup gợi ý.
 */

const roles = [
  { key: "student", username: DEMO.student, home: /\/sinh-vien$/ },
  { key: "lecturer", username: DEMO.lecturer, home: /\/giang-vien$/ },
  { key: "admin", username: DEMO.admin, home: /\/quan-tri$/ },
] as const;

setup.beforeAll(async () => {
  await fs.mkdir("tests/guide/.auth", { recursive: true });
});

for (const r of roles) {
  setup(`đăng nhập ${r.key}`, async ({ page }) => {
    await page.goto("/dang-nhap");
    const username = page.getByLabel("Mã sinh viên / Mã giảng viên");
    await waitForHydration(username);
    await username.fill(r.username);
    await page.getByLabel("Mật khẩu", { exact: true }).fill(DEMO.password);
    await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
    await expect(page).toHaveURL(r.home);
    await page.evaluate(([key, value]) => localStorage.setItem(key, value), [HINTS_KEY, serializeHints(HINTS_OFF_STATE)] as const);
    await page.context().storageState({ path: GUIDE_AUTH[r.key] });
  });
}
