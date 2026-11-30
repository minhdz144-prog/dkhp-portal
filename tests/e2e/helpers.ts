import path from "node:path";
import { expect, type Locator, type Page } from "@playwright/test";
import { testkit } from "../../scripts/lib/testkit";

/** Trạng thái đồng ý cookie cho ngữ cảnh (Giai đoạn 9) — xem `storage-state.ts`. */
export { consentState, EMPTY_STATE, withConsent, withoutConsent } from "./storage-state";

/** Phiên đăng nhập đã lưu của từng vai trò (tạo bởi auth.setup.ts). */
export const AUTH = {
  student: "tests/e2e/.auth/student.json",
  lecturer: "tests/e2e/.auth/lecturer.json",
  admin: "tests/e2e/.auth/admin.json",
} as const;

export const DEMO = { student: "2451010001", lecturer: "gv001", admin: "phongdaotao", password: "LoTrinh@2026" } as const;

/**
 * Ảnh chụp màn hình → test-results/screens/ (xem lại giao diện, chọn ảnh cho báo cáo).
 * `animations: "disabled"` (v3, T7.01): tua hiệu ứng CSS/chuyển trang tới trạng thái cuối → ảnh báo cáo
 * không bị chụp giữa lúc mờ dần/trượt.
 */
/** `fullPage: false` cho cảnh có lớp phủ cố định (hộp thoại, mini-chat): ảnh toàn trang chỉ phủ mờ đúng 1 khung nhìn. */
export async function shot(page: Page, name: string, { fullPage = true }: { fullPage?: boolean } = {}) {
  // Số đếm động (T8.03) chỉ đếm lên khi cuộn tới → ảnh toàn trang chụp không cuộn sẽ ghi "0". Cuộn xuống cuối cho đếm xong.
  // (chỉ số đang HIỆN: trang chủ ẩn trong <Activity> sau khi chuyển trang vẫn còn trong DOM)
  if ((await page.locator("[data-count-up]").filter({ visible: true }).count()) > 0) {
    const y = await page.evaluate(() => window.scrollY);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(1_000);
    await page.evaluate((top) => window.scrollTo(0, top), y);
  }
  await page.screenshot({ path: path.join("test-results", "screens", `${name}.png`), fullPage, animations: "disabled" });
}

/**
 * Hủy MỌI lớp SV demo đang đăng ký (SV demo ban đầu chưa đăng ký gì) — đang ở trang đăng ký. Dùng trong `finally`/`catch`
 * của ca có gửi đăng ký: ca đỏ giữa chừng mà còn sót lớp thì các ca sau đỏ dây chuyền (Phiên 14).
 */
export async function cancelAllEnrollments(page: Page) {
  if (!page.url().includes("/sinh-vien/dang-ky-hoc-phan")) await page.goto("/sinh-vien/dang-ky-hoc-phan");
  const tab = page.getByRole("tab", { name: /Đã đăng ký \(\d+\)/ });
  await expect(tab).toBeVisible();
  const count = async () => Number((await tab.textContent())?.match(/\((\d+)\)/)?.[1] ?? 0);
  for (let n = await count(); n > 0; n--) {
    await tab.click();
    await page.getByRole("tabpanel").getByRole("button", { name: "Hủy đăng ký" }).first().click();
    await page.getByRole("dialog").getByRole("button", { name: "Hủy đăng ký" }).click();
    await expect(page.getByRole("tab", { name: `Đã đăng ký (${n - 1})` })).toBeVisible();
  }
  await page.getByRole("tab", { name: "Chọn lớp" }).click();
}

/**
 * Chờ React HYDRATE xong phần tử (React gắn khóa `__reactFiber…` lên nút DOM). Nút đã HIỆN từ HTML server chưa có nghĩa
 * là đã chạy: bấm link trước khi hydrate = tải lại cả trang (mất probe); tua đồng hồ trước khi hydrate = setInterval
 * làm mới 30 s chưa đăng ký (lỗi chập chờn tìm ra ở Phiên 14); gõ vào ô trước khi hydrate = React Hook Form đặt lại
 * ô về giá trị mặc định lúc đăng ký ô (T7.07 — đăng nhập gõ tay).
 */
export async function waitForHydration(locator: Locator) {
  await expect
    .poll(() => locator.evaluate((el) => Object.keys(el).some((k) => k.startsWith("__reactFiber"))), { message: "React chưa hydrate" })
    .toBe(true);
}

/**
 * Bấm nút mở hộp thoại cho tới khi hộp thoại hiện. Lần đầu dev server biên dịch trang chậm → nút đã hiện
 * nhưng React CHƯA hydrate, cú bấm đầu bị bỏ qua (nguyên nhân lỗi chập chờn ở admin.spec — Phiên 8).
 */
export async function openDialog(page: Page, trigger: Locator) {
  const dialog = page.getByRole("dialog");
  await expect(async () => {
    if (!(await dialog.isVisible())) await trigger.click();
    await expect(dialog).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  return dialog;
}

/**
 * Trợ lý AI (Gđ 10): xóa hội thoại + đồng ý + lượt dùng của ĐÚNG 1 SV (mặc định SV demo) — gọi ở `beforeEach` mọi ca
 * Trợ lý. ⚠ Chạy E2E xóa lịch sử Trợ lý của SV 2451010001 (test tay bằng SV khác nếu muốn giữ).
 */
export function assistantReset(student: string = DEMO.student) {
  testkit("assistant-reset", "--student", student);
}

/**
 * Xóa lượt đăng nhập của máy kiểm thử (T11.03–T11.04): spec đăng nhập qua form nhiều lần dồn trong 1 phút sẽ chạm giới hạn
 * 10 lần/phút/IP (đúng thiết kế — gặp trên bản build vì chạy nhanh). Gọi ở `beforeEach`.
 */
export function clearLoginAttempts() {
  testkit("login-attempts-clear");
}

/** Đặt sẵn đồng ý (phiên bản hiện tại, đã xác nhận 18+) cho ca không kiểm khối đồng ý. */
export function assistantConsent(student: string = DEMO.student) {
  testkit("assistant-consent", "--student", student);
}
