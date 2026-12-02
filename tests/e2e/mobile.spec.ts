import { expect, test } from "@playwright/test";
import { AUTH, cancelAllEnrollments, shot } from "./helpers";

/** Khổ điện thoại (412 × 915): khu sinh viên mobile-first — bottom nav, TKB dạng danh sách, menu công khai dạng sheet. */

test("trang công khai: menu ☰ mở sheet", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Mở menu" }).click();
  await expect(page.getByRole("dialog")).toContainText("Chương trình đào tạo");
  await shot(page, "40-mobile-menu");
});

test.describe("sinh viên trên điện thoại", () => {
  test.use({ storageState: AUTH.student });

  test("bottom nav + màn hình đăng ký + thanh tín chỉ", async ({ page }) => {
    await page.goto("/sinh-vien");
    const nav = page.getByRole("navigation", { name: "Điều hướng nhanh" });
    await expect(nav).toBeVisible();
    // bottom nav thuộc KHUNG TĨNH (hiện trước nội dung) → chờ nội dung trang rồi mới chụp (ảnh v3 lần đầu chụp trúng skeleton)
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Xin chào");
    await shot(page, "41-mobile-sv-tong-quan");
    await nav.getByRole("link", { name: /Đăng ký/ }).click();
    await expect(page).toHaveURL(/dang-ky-hoc-phan/);
    await expect(page.getByText(/\/ 25 tín chỉ/)).toBeVisible();
    await shot(page, "42-mobile-sv-dang-ky");
  });

  // T7.04: việc gấp lên đầu — tuyến 8 học kỳ không còn chiếm cả màn hình đầu trên điện thoại
  test("tổng quan: 'Hôm nay' nằm trong 1,5 màn hình đầu; tuyến chỉ hiện cửa sổ ≤ 3 ga", async ({ page }) => {
    await page.goto("/sinh-vien");
    // chờ ô lịch đăng ký THẬT (không phải skeleton) rồi mới đo vị trí
    await expect(page.getByRole("heading", { name: "Lịch đăng ký của trường" })).toBeVisible();
    const today = page.getByRole("heading", { name: /Hôm nay/ });
    await expect(today).toBeVisible();
    const box = await today.boundingBox();
    expect(box!.y, "tiêu đề Hôm nay bị đẩy quá xa").toBeLessThan(1.5 * 915);
    const route = page.getByRole("list", { name: /Các học kỳ/ }).filter({ visible: true });
    await expect(route).toHaveCount(1);
    expect(box!.y, "Hôm nay phải đứng TRƯỚC lộ trình").toBeLessThan((await route.boundingBox())!.y);
    expect(await route.getByRole("listitem").count()).toBeLessThanOrEqual(3);
    await expect(page.getByRole("link", { name: /Xem cả lộ trình/ })).toBeVisible();
  });

  // T7.03: dưới 1280px thanh tổng tín chỉ + nút Đăng ký vẫn DÍNH đáy (ngay trên bottom nav) khi cuộn danh sách lớp
  test("thanh tổng tín chỉ dính đáy khi cuộn danh sách lớp", async ({ page }) => {
    await page.goto("/sinh-vien/dang-ky-hoc-phan");
    const bar = page.getByRole("region", { name: "Tổng tín chỉ" });
    await expect(bar).toBeVisible();
    await expect(page.getByText(/\/ 25 tín chỉ/)).toHaveCount(1); // đúng 1 bản trong DOM
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight / 2));
    const [b, n, vh] = await Promise.all([
      bar.boundingBox(),
      page.getByRole("navigation", { name: "Điều hướng nhanh" }).boundingBox(),
      page.evaluate(() => window.innerHeight),
    ]);
    expect(b!.y + b!.height, "thanh bị bottom nav che").toBeLessThanOrEqual(n!.y + 1);
    expect(b!.y, "thanh không còn dính đáy khi cuộn").toBeGreaterThanOrEqual(vh - (n!.height + b!.height + 24));
  });

  // v3 (T7.02): bottom nav cố định KHÔNG che phần cuối nội dung; mỗi mục đủ lớn để chạm (≥ 44px — WCAG 2.5.5)
  test("bottom nav không che nội dung, mục chạm ≥ 44px", async ({ page }) => {
    await page.goto("/sinh-vien");
    const nav = page.getByRole("navigation", { name: "Điều hướng nhanh" });
    await expect(nav).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Xin chào"); // nội dung thật, không phải skeleton
    for (const link of await nav.getByRole("link").all()) {
      const box = await link.boundingBox();
      expect(box?.height ?? 0, "mục bottom nav quá thấp").toBeGreaterThanOrEqual(44);
      expect(box?.width ?? 0, "mục bottom nav quá hẹp").toBeGreaterThanOrEqual(44);
    }
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const gap = await page.evaluate(() => {
      const main = document.getElementById("noi-dung")!;
      const navTop = document.querySelector('nav[aria-label="Điều hướng nhanh"]')!.getBoundingClientRect().top;
      // phần tử hiển thị nằm thấp nhất trong <main>
      let bottom = 0;
      for (const el of Array.from(main.querySelectorAll("*"))) {
        const r = el.getBoundingClientRect();
        if (r.height > 0 && getComputedStyle(el).visibility !== "hidden") bottom = Math.max(bottom, r.bottom);
      }
      return navTop - bottom;
    });
    expect(gap, "phần cuối nội dung bị bottom nav che").toBeGreaterThanOrEqual(0);
  });
});

/** T4.10 — rà UX điện thoại cho phần mới của Phiên 8 (chuông, .ics/in TKB, CSV). Không cuộn ngang = bố cục không tràn. */
async function expectNoHorizontalScroll(page: import("@playwright/test").Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, "trang bị tràn ngang trên điện thoại").toBeLessThanOrEqual(0);
}

/**
 * Rà 02/12: thanh tab trang Đăng ký (4 tab) rộng hơn màn hình 360px; TabsList `justify-content: center` + cuộn ngang → phần
 * tràn chia ĐỀU 2 bên, phần bên trái KHÔNG cuộn tới được → tab "Chọn lớp" bị cắt còn "…ớp". Sửa: `safe center`.
 */
test.describe("thanh tab trên điện thoại hẹp (360px)", () => {
  test.use({ storageState: AUTH.student, viewport: { width: 360, height: 780 } });

  test("Đăng ký: tab đầu nằm trọn trong khung; cuộn hết sang phải thấy trọn tab cuối", async ({ page }) => {
    await page.goto("/sinh-vien/dang-ky-hoc-phan");
    const list = page.getByRole("tablist");
    const tabs = list.getByRole("tab");
    await expect(tabs.first()).toHaveText("Chọn lớp");
    const edges = () =>
      list.evaluate((el) => {
        const box = el.getBoundingClientRect();
        const t = Array.from(el.querySelectorAll('[role="tab"]')).map((x) => x.getBoundingClientRect());
        return { left: box.left, right: box.right, first: t[0]!.left, last: t[t.length - 1]!.right, overflows: el.scrollWidth > el.clientWidth };
      });
    const start = await edges();
    expect(start.overflows, "4 tab phải tràn ở 360px thì ca này mới có ý nghĩa").toBe(true);
    expect(start.first).toBeGreaterThanOrEqual(start.left);
    await list.evaluate((el) => el.scrollTo({ left: el.scrollWidth }));
    const end = await edges();
    expect(end.last).toBeLessThanOrEqual(end.right + 0.5);
  });
});

test.describe("phần mới trên điện thoại — sinh viên", () => {
  test.use({ storageState: AUTH.student });

  test("TKB: đăng ký 1 lớp → danh sách theo ngày + nút .ics/In TKB, không tràn ngang (rồi hủy)", async ({ page }) => {
    await page.goto("/sinh-vien/dang-ky-hoc-phan");
    await cancelAllEnrollments(page); // lượt chạy trước bị ngắt giữa chừng thì dọn trước
    await page.getByRole("button", { name: "Chọn lớp SE3005-02" }).click();
    await page.getByRole("button", { name: "Đăng ký 1 lớp" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Gửi đăng ký" }).click();
    try {
      await expect(page.getByRole("region", { name: "Kết quả đăng ký" })).toContainText("Đã đăng ký");
      // < 1280px (T7.03): gửi xong có lớp thành công → tự sang tab TKB để thấy lớp vừa đăng ký
      await expect(page.getByRole("tab", { name: /Thời khóa biểu/ })).toHaveAttribute("aria-selected", "true");
      await expect(page.getByRole("complementary", { name: "Thời khóa biểu xem trước" })).toContainText("Vừa đăng ký");
      await page.getByRole("navigation", { name: "Điều hướng nhanh" }).getByRole("link", { name: "Lịch học" }).click();
      await expect(page).toHaveURL(/thoi-khoa-bieu/);
      await expect(page.getByRole("link", { name: /Thêm vào lịch/ })).toBeVisible();
      await expect(page.getByRole("button", { name: "In TKB" })).toBeVisible();
      await shot(page, "43-mobile-sv-tkb");
      await expect(page.getByText("SE3005-02").filter({ visible: true }).first()).toBeVisible();
      await expectNoHorizontalScroll(page);
      await shot(page, "43-mobile-sv-tkb");
    } finally {
      await page.goto("/sinh-vien/dang-ky-hoc-phan");
      await cancelAllEnrollments(page); // hoàn tác
    }
  });

  test("chuông: mở danh sách nằm gọn trong màn hình", async ({ page }) => {
    await page.goto("/sinh-vien");
    await page.getByRole("button", { name: /^Thông báo/ }).click();
    const menu = page.getByRole("menu");
    await expect(menu).toBeVisible();
    const box = await menu.boundingBox();
    const vw = page.viewportSize()!.width;
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(vw);
    await shot(page, "44-mobile-sv-chuong");
    await page.keyboard.press("Escape");
    await page.goto("/sinh-vien/thong-bao-ca-nhan");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expectNoHorizontalScroll(page);
  });
});

test.describe("phần mới trên điện thoại — giảng viên", () => {
  test.use({ storageState: AUTH.lecturer });

  test("lịch dạy + lớp học phần (nút CSV) không tràn ngang", async ({ page }) => {
    await page.goto("/giang-vien/lich-day");
    await expect(page.getByRole("link", { name: /Thêm vào lịch/ })).toBeVisible();
    await expectNoHorizontalScroll(page);
    // Lớp CÓ sinh viên mới có nút CSV → lấy theo đường dẫn tải ở trang PĐT là không được (khác vai trò) → thử lần lượt các lớp của GV
    await page.goto("/giang-vien/lop-hoc-phan");
    const hrefs = await page.locator('a[href^="/giang-vien/lop-hoc-phan/"]').evaluateAll((els) => [...new Set(els.map((e) => e.getAttribute("href")!))]);
    let found = false;
    for (const href of hrefs) {
      await page.goto(href);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      // trang lớp: có SV → bảng + nút CSV; không có → trạng thái rỗng
      await expect(page.getByRole("link", { name: /^Xuất CSV/ }).or(page.getByText("Lớp chưa có sinh viên"))).toBeVisible();
      if (await page.getByRole("link", { name: /^Xuất CSV/ }).isVisible()) {
        found = true;
        break;
      }
    }
    expect(found, "GV demo phải có ít nhất 1 lớp có sinh viên").toBe(true);
    await expectNoHorizontalScroll(page);
    await shot(page, "45-mobile-gv-lop");
  });
});
