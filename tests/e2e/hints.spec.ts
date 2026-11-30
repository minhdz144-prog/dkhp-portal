import { expect, test, type Locator, type Page } from "@playwright/test";
import { DEFAULT_HINTS_STATE, HINTS_KEY, parseHints, serializeHints } from "@/lib/guide/hints-storage";
import { AUTH, cancelAllEnrollments, shot, waitForHydration } from "./helpers";

/**
 * GỢI Ý LẦN ĐẦU (T8.04). Phiên đã lưu của auth.setup có trạng thái "tắt mọi gợi ý" (để spec cũ + video không thấy gợi ý)
 * → mỗi ca XÓA khóa MỘT lần rồi tải lại. KHÔNG dùng `addInitScript`: nó chạy lại ở MỌI lần điều hướng → xóa luôn trạng
 * thái "đã xem" mà ca đang muốn kiểm (red team RT5).
 */

const hint = (page: Page) => page.getByRole("dialog", { name: "Gợi ý" });

async function freshHints(page: Page, url: string) {
  await page.goto(url);
  await page.evaluate((key) => localStorage.removeItem(key), HINTS_KEY);
  await page.reload();
}

const stored = (page: Page) => page.evaluate((key) => localStorage.getItem(key), HINTS_KEY).then(parseHints);

/** Popup nằm SÁT phần tử đích (khoảng hở giữa 2 hình chữ nhật ≤ 24px theo cả 2 trục). */
async function expectNear(popup: Locator, target: Locator) {
  await expect(async () => {
    const a = (await popup.boundingBox())!;
    const b = (await target.boundingBox())!;
    const gapX = Math.max(0, a.x - (b.x + b.width), b.x - (a.x + a.width));
    const gapY = Math.max(0, a.y - (b.y + b.height), b.y - (a.y + a.height));
    expect(Math.max(gapX, gapY), `gợi ý cách phần tử đích quá xa (${gapX}, ${gapY})`).toBeLessThanOrEqual(24);
  }).toPass({ timeout: 5_000 });
}

/**
 * Không có gợi ý. Mặc định chờ 1,5 s — đủ cho các nhánh đọc trạng thái (đã xem / tắt / lỗi bộ nhớ) vốn trả về ngay sau
 * hydrate; ca "thiếu phần tử đích" truyền 6 s (> thời gian chờ đích 5 s của component). Gọi SAU khi trang đã hydrate.
 */
async function expectNoHint(page: Page, wait = 1_500) {
  await page.waitForTimeout(wait);
  await expect(hint(page)).toHaveCount(0);
}

test.describe("gợi ý lần đầu — sinh viên (1440×900)", () => {
  test.use({ storageState: AUTH.student });

  test("đăng ký: 3 bước cạnh đúng phần tử, không cướp focus; bấm Chọn khi gợi ý mở → lớp được chọn + gợi ý đóng; tải lại không hiện nữa", async ({ page }) => {
    await freshHints(page, "/sinh-vien/dang-ky-hoc-phan");
    const h = hint(page);
    await expect(h).toBeVisible();
    await expect(h).toContainText("Bước 1/3");
    await expectNear(h, page.locator('[data-guide="dang-ky.loc"]'));
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]'))), "gợi ý không được cướp focus").toBe(false);
    await shot(page, "32-goi-y-dang-ky");

    await h.getByRole("button", { name: "Tiếp" }).click();
    await expect(h).toContainText("Bước 2/3");
    const chon = page.locator('[data-guide="dang-ky.chon"]:enabled').first();
    await expectNear(h, chon);

    // bấm ra ngoài (chính nút Chọn) → gợi ý đóng VÀ nút vẫn chạy
    await chon.click();
    await expect(h).toBeHidden();
    await expect(page.getByRole("button", { name: "Đăng ký 1 lớp" })).toBeVisible();
    expect((await stored(page)).seen).toContain("dang-ky-hoc-phan");

    await page.reload();
    await waitForHydration(page.getByRole("searchbox", { name: "Tìm học phần" }));
    await expectNoHint(page);
  });

  test("đi hết 3 bước → Đã hiểu; Esc cũng đóng (= đã xem)", async ({ page }) => {
    await freshHints(page, "/sinh-vien/dang-ky-hoc-phan");
    const h = hint(page);
    await h.getByRole("button", { name: "Tiếp" }).click();
    await h.getByRole("button", { name: "Tiếp" }).click();
    await expect(h).toContainText("Bước 3/3");
    await expectNear(h, page.locator('[data-guide="dang-ky.gui"]'));
    await h.getByRole("button", { name: "Đã hiểu" }).click();
    await expect(h).toBeHidden();

    await page.evaluate((key) => localStorage.removeItem(key), HINTS_KEY);
    await page.reload();
    await expect(h).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(h).toBeHidden();
    expect((await stored(page)).seen).toEqual(["dang-ky-hoc-phan"]);
  });

  test("Tắt mọi gợi ý → lưu off (màn chưa xem cũng không hiện); Xem video → /huong-dan#<chức năng>", async ({ page }) => {
    await freshHints(page, "/sinh-vien/dang-ky-hoc-phan");
    await hint(page).getByRole("button", { name: "Tắt mọi gợi ý" }).click();
    await expect(hint(page)).toBeHidden();
    expect(await stored(page)).toEqual({ v: 1, seen: [], off: true });
    await page.reload();
    await expectNoHint(page);

    await freshHints(page, "/sinh-vien/dang-ky-hoc-phan");
    await hint(page).getByRole("link", { name: "Xem video" }).click();
    await expect(page).toHaveURL(/\/huong-dan#dang-ky-hoc-phan$/);
    expect((await stored(page)).seen).toContain("dang-ky-hoc-phan");
  });

  test("TKB chưa có lớp (không có phần tử đích) → không hiện, và KHÔNG đánh dấu đã xem", async ({ page }) => {
    await freshHints(page, "/sinh-vien/thoi-khoa-bieu");
    await expect(page.getByText("Chưa có lịch học")).toBeVisible();
    await expectNoHint(page, 6_000);
    expect((await stored(page)).seen).not.toContain("thoi-khoa-bieu");
  });

  test("/huong-dan: Bật lại gợi ý → trang đăng ký hiện lại gợi ý", async ({ page }) => {
    await page.goto("/sinh-vien/dang-ky-hoc-phan"); // phiên E2E: đang TẮT gợi ý
    await waitForHydration(page.getByRole("searchbox", { name: "Tìm học phần" }));
    await expectNoHint(page);
    await page.goto("/huong-dan");
    const reset = page.getByRole("button", { name: "Bật lại gợi ý" });
    await waitForHydration(reset);
    await reset.click();
    await expect(page.getByRole("status").filter({ hasText: "Đã bật lại gợi ý" })).toBeVisible();
    await page.goto("/sinh-vien/dang-ky-hoc-phan");
    await expect(hint(page)).toBeVisible();
  });

  test("localStorage bị chặn (ném lỗi) → không gợi ý, trang vẫn chạy bình thường (không lỗi)", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    await page.goto("/sinh-vien");
    // trạng thái MẶC ĐỊNH (chưa xem) → nếu đọc được bộ nhớ thì gợi ý PHẢI hiện; ca này chỉ có ý nghĩa khi bộ nhớ bị chặn
    await page.evaluate(([key, value]) => localStorage.setItem(key, value), [HINTS_KEY, serializeHints(DEFAULT_HINTS_STATE)] as const);
    const link = page.getByRole("navigation", { name: "Menu khu vực" }).getByRole("link", { name: "Đăng ký học phần" });
    await waitForHydration(link);
    // T9.03 (red team #11): CHỈ chặn khóa gợi ý — chặn mọi khóa thì bản ghi đồng ý cũng đọc không được → gợi ý không
    // được render vì "chưa cho phép", ca xanh nhờ lý do khác (xanh giả)
    await page.evaluate((hintsKey) => {
      const original = Storage.prototype.getItem;
      Storage.prototype.getItem = function (key: string) {
        if (key === hintsKey) throw new Error("chặn bộ nhớ");
        return original.call(this, key);
      };
    }, HINTS_KEY);
    await link.click(); // điều hướng phía client: giữ bản getItem đã bị ghi đè
    const search = page.getByRole("searchbox", { name: "Tìm học phần" });
    await waitForHydration(search);
    await expectNoHint(page);
    await expect(search).toBeVisible(); // không rơi vào trang lỗi
    expect(errors).toEqual([]);
  });

  test("TKB có lớp: Bước 1/2 cạnh lịch tuần → Bước 2/2 cạnh nút .ics (rồi hủy đăng ký)", async ({ page }) => {
    await page.goto("/sinh-vien/dang-ky-hoc-phan");
    await cancelAllEnrollments(page);
    // SE3902-01: lớp KHÔNG spec nào kiểm thông báo (đăng ký/hủy để lại thông báo — student.spec kiểm chuông theo SE3005-02)
    await page.getByRole("button", { name: "Chọn lớp SE3902-01" }).click();
    await page.getByRole("button", { name: "Đăng ký 1 lớp" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Gửi đăng ký" }).click();
    try {
      await expect(page.getByRole("region", { name: "Kết quả đăng ký" })).toContainText("Đã đăng ký");
      await freshHints(page, "/sinh-vien/thoi-khoa-bieu");
      const h = hint(page);
      await expect(h).toContainText("Bước 1/2");
      await expect(h).toBeInViewport();
      await expectNear(h, page.locator('[data-guide="tkb.lich"]'));
      await h.getByRole("button", { name: "Tiếp" }).click();
      await expect(h).toContainText("Bước 2/2");
      await expectNear(h, page.locator('[data-guide="tkb.ics"]'));
      await h.getByRole("button", { name: "Đã hiểu" }).click();
      expect((await stored(page)).seen).toEqual(["thoi-khoa-bieu"]);
    } finally {
      await page.goto("/sinh-vien/dang-ky-hoc-phan");
      await cancelAllEnrollments(page); // hoàn tác
    }
  });
});

test.describe("gợi ý lần đầu — điện thoại 412×915", () => {
  test.use({ storageState: AUTH.student, viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });

  test("popup nằm trọn trong màn hình; vuốt cuộn KHÔNG làm mất gợi ý", async ({ page }) => {
    await freshHints(page, "/sinh-vien/dang-ky-hoc-phan");
    const h = hint(page);
    await expect(h).toBeVisible();
    await expectNear(h, page.locator('[data-guide="dang-ky.loc"]')); // đã định vị (trước đó Base UI đặt ở góc 0,0 + mờ)
    const box = (await h.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(412);
    expect(box.y + box.height).toBeLessThanOrEqual(915);

    // Base UI coi touchmove > 10px ngoài popup là "bấm ra ngoài" → vuốt cuộn lần đầu sẽ làm mất gợi ý vĩnh viễn (review)
    const y0 = box.y + box.height + 120 < 800 ? box.y + box.height + 120 : box.y - 60;
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 60, y: y0 }] });
    for (const dy of [15, 40, 80]) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 60, y: y0 - dy }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.waitForTimeout(500);
    // gợi ý KHÔNG bị tính là đã xem; vuốt có quán tính đẩy phần tử đích ra khỏi màn hình → popup tạm ẩn
    // (`data-anchor-hidden`), cuộn lại thì hiện lại đúng chỗ
    expect((await stored(page)).seen).not.toContain("dang-ky-hoc-phan");
    // quán tính vuốt có thể còn trôi sau 500 ms → cuộn về đầu tới khi THẬT SỰ đứng ở 0 (chập chờn ở cổng Gđ 14)
    await expect(async () => {
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(150);
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
    }).toPass({ timeout: 5_000 });
    await expect(h).toBeVisible();
    await expectNear(h, page.locator('[data-guide="dang-ky.loc"]'));
    await shot(page, "32-goi-y-dien-thoai");
  });
});

test.describe("gợi ý lần đầu — giảng viên", () => {
  test.use({ storageState: AUTH.lecturer });

  test("nhập điểm: Bước 1/2 cạnh ô điểm → Bước 2/2 cạnh Lưu điểm", async ({ page }) => {
    await page.goto("/giang-vien/lop-hoc-phan");
    await page.locator('a[href^="/giang-vien/lop-hoc-phan/"]').first().click(); // như lecturer.spec (lớp chưa khóa điểm)
    await expect(page).toHaveURL(/\/giang-vien\/lop-hoc-phan\/[0-9a-f]{24}$/);
    await page.evaluate((key) => localStorage.removeItem(key), HINTS_KEY);
    await page.reload();
    const h = hint(page);
    await expect(h).toContainText("Bước 1/2");
    await expectNear(h, page.locator('[data-guide="nhap-diem.o"]').first());
    await h.getByRole("button", { name: "Tiếp" }).click();
    await expect(h).toContainText("Bước 2/2");
    await expect(h).toContainText("Khóa điểm");
    await expectNear(h, page.locator('[data-guide="nhap-diem.luu"]'));
    await h.getByRole("button", { name: "Đã hiểu" }).click();
    expect((await stored(page)).seen).toEqual(["nhap-diem"]);
  });
});

test.describe("gợi ý lần đầu — Phòng Đào tạo (chế độ tối)", () => {
  test.use({ storageState: AUTH.admin, colorScheme: "dark" });

  test("đợt đăng ký: nút tạo đợt → cột trạng thái", async ({ page }) => {
    await freshHints(page, "/quan-tri/dot-dang-ky");
    const h = hint(page);
    await expect(h).toContainText("Bước 1/2");
    await expectNear(h, page.locator('[data-guide="dot.tao"]'));
    await shot(page, "32-goi-y-toi");
    await h.getByRole("button", { name: "Tiếp" }).click();
    await expectNear(h, page.locator('[data-guide="dot.trang-thai"]'));
    await h.getByRole("button", { name: "Đã hiểu" }).click();
    await expect(h).toBeHidden();
    expect((await stored(page)).seen).toEqual(["dot-dang-ky"]);
  });
});
