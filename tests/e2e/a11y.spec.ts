import { expect, test, type Page } from "@playwright/test";
import { audit } from "./a11y-audit";
import { AUTH, EMPTY_STATE, shot } from "./helpers";

/**
 * RÀ KHẢ NĂNG TRUY CẬP + LỖI CONSOLE trên mọi trang chính (không cần thư viện thêm — kiểm bằng DOM).
 * Mỗi trang phải:
 *  - không có lỗi JavaScript (pageerror) / console.error;
 *  - có đúng 1 thẻ h1 hiển thị;
 *  - ảnh có thuộc tính alt; ô nhập có nhãn; nút/liên kết có tên đọc được; id không trùng.
 * Ngưỡng tham chiếu: WCAG 2.1 mức A các tiêu chí 1.1.1, 1.3.1, 2.4.4, 4.1.1, 4.1.2.
 */

/**
 * Thương hiệu (T7.07): web dùng như sản phẩm thật → tiêu đề tab có "Ntt.site", không còn tên cũ "Lộ Trình"
 * (chữ hoa T — tên tính năng "Lộ trình của bạn" vẫn giữ) và không còn chữ "demo" ở bất kỳ đâu trên trang.
 */
async function brandIssues(page: Page): Promise<string[]> {
  const { title, text } = await page.evaluate(() => ({ title: document.title, text: document.body.innerText }));
  const out: string[] = [];
  if (!title.includes("Ntt.site")) out.push(`thương hiệu: tiêu đề tab thiếu "Ntt.site" — "${title}"`);
  if (/Lộ Trình/.test(`${title}\n${text}`)) out.push('thương hiệu: còn tên cũ "Lộ Trình"');
  const demo = /\bdemo\b/i.exec(text);
  if (demo) out.push(`thương hiệu: còn chữ "demo" — "…${text.slice(Math.max(0, demo.index - 40), demo.index + 40)}…"`);
  return out;
}

async function checkPage(page: Page, path: string) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console.error: ${m.text().slice(0, 200)}`);
  });
  const res = await page.goto(path);
  expect(res?.status(), `${path} trả HTTP lỗi`).toBeLessThan(400);
  await page.waitForLoadState("networkidle");
  // Chờ React tráo XONG mọi ranh giới <Suspense> đang stream (template B:… + div ẩn S:…). Trong lúc chờ, DOM tạm có cả
  // bản dự phòng lẫn bản thật → "id trùng" giả (đã đo: lúc networkidle còn 12 đoạn chờ, 3 giây sau 0 đoạn, 0 id trùng).
  await page.waitForFunction(() => !document.querySelector("template[id^='B:'], div[hidden][id^='S:']"), undefined, { timeout: 15_000 });
  // `SCREENS=1 npx playwright test a11y.spec.ts` → chụp mọi trang để rà giao diện bằng mắt (T7.06), không thêm test riêng
  if (process.env.SCREENS) await shot(page, `v3/${path.replace(/^\//, "").replace(/[^a-z0-9-]+/gi, "_") || "trang-chu"}`);
  const issues = await audit(page);
  const report = [...errors, ...issues.map((i) => `${i.rule}: ${i.detail}`), ...(await brandIssues(page))];
  expect(report, `${path}\n${report.join("\n")}`).toEqual([]);
}

const PUBLIC = ["/", "/thong-bao", "/thong-bao/dao-tao", "/chuong-trinh-dao-tao", "/chuong-trinh-dao-tao/7480103", "/khoa-vien", "/gioi-thieu", "/huong-dan", "/van-ban-quy-dinh", "/quyen-rieng-tu", "/dieu-khoan", "/dang-nhap", "/quen-mat-khau"];
const STUDENT = ["/sinh-vien", "/sinh-vien/dang-ky-hoc-phan", "/sinh-vien/thoi-khoa-bieu", "/sinh-vien/ket-qua", "/sinh-vien/chuong-trinh", "/sinh-vien/tai-khoan", "/sinh-vien/thong-bao-ca-nhan", "/sinh-vien/tro-ly", "/sinh-vien/nguyen-vong", "/sinh-vien/hoc-phi"];
const LECTURER = ["/giang-vien", "/giang-vien/lop-hoc-phan", "/giang-vien/lich-day", "/giang-vien/tai-khoan", "/giang-vien/thong-bao-ca-nhan"];
const ADMIN = [
  "/quan-tri",
  "/quan-tri/hoc-ky",
  "/quan-tri/hoc-phan",
  "/quan-tri/lop-hoc-phan",
  "/quan-tri/dot-dang-ky",
  "/quan-tri/dot-nguyen-vong",
  "/quan-tri/hoc-phi",
  "/quan-tri/tin-tuc",
  "/quan-tri/nguoi-dung",
  "/quan-tri/khoa-nganh",
  "/quan-tri/chuong-trinh-dao-tao",
  "/quan-tri/nhat-ky",
];

test.describe("A11y — cổng công khai", () => {
  for (const path of PUBLIC) test(path, async ({ page }) => checkPage(page, path));

  test("chi tiết tin + CTĐT ngành", async ({ page }) => {
    await page.goto("/thong-bao");
    const news = await page.locator('a[href^="/thong-bao/bai/"]').first().getAttribute("href");
    await checkPage(page, news!);
    await page.goto("/chuong-trinh-dao-tao");
    const major = await page.locator('a[href^="/chuong-trinh-dao-tao/"]').first().getAttribute("href");
    await checkPage(page, major!);
  });
});

// T9.03–T9.04: banner cookie hiện (khách chưa quyết) cũng phải đạt các luật trên — nút có tên, không id trùng, 1 h1
test.describe("A11y — banner cookie (chưa quyết)", () => {
  test.use({ storageState: EMPTY_STATE });
  for (const path of ["/", "/quyen-rieng-tu", "/dang-nhap"]) {
    test(path, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole("region", { name: "Ntt.site dùng cookie" })).toBeVisible();
      await checkPage(page, path);
    });
  }
});

test.describe("A11y — sinh viên", () => {
  test.use({ storageState: AUTH.student });
  for (const path of STUDENT) test(path, async ({ page }) => checkPage(page, path));
});

test.describe("A11y — giảng viên", () => {
  test.use({ storageState: AUTH.lecturer });
  for (const path of LECTURER) test(path, async ({ page }) => checkPage(page, path));

  test("chi tiết lớp (nhập điểm)", async ({ page }) => {
    await page.goto("/giang-vien/lop-hoc-phan");
    const href = await page.locator('a[href^="/giang-vien/lop-hoc-phan/"]').first().getAttribute("href");
    await checkPage(page, href!);
  });
});

test.describe("A11y — Phòng Đào tạo", () => {
  test.use({ storageState: AUTH.admin });
  for (const path of ADMIN) test(path, async ({ page }) => checkPage(page, path));
});
