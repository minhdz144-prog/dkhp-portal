import { expect, test } from "@playwright/test";
import { AUTH, shot, openDialog } from "./helpers";

/** Phòng Đào tạo: bảng điều khiển + các hộp thoại CRUD (Server Action gọi từ trình duyệt). Dữ liệu thử đều bị xóa lại. */
test.use({ storageState: AUTH.admin });

/** Rà điện thoại 02/12 — Khoa – Ngành: ô tìm ngành rộng cố định 256px đẩy nút "Tìm" ra ngoài 20px ở 320px; biểu tượng website khoa 16×16px. */
test.describe("PĐT trên điện thoại 320px", () => {
  test.use({ viewport: { width: 320, height: 720 }, isMobile: true, hasTouch: true });

  test("không tràn ngang, tìm ngành được, liên kết website khoa đủ to để chạm (≥ 24px)", async ({ page }) => {
    await page.goto("/quan-tri/khoa-nganh");
    const search = page.getByRole("search");
    await expect(search.getByRole("button", { name: "Tìm" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    const tim = await search.getByRole("button", { name: "Tìm" }).boundingBox();
    expect((tim?.x ?? 0) + (tim?.width ?? 999)).toBeLessThanOrEqual(320);

    const sites = page.getByRole("link", { name: /^Website / });
    expect(await sites.count()).toBeGreaterThan(0);
    for (const box of await sites.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON() as DOMRect))) {
      expect(box.width).toBeGreaterThanOrEqual(24);
      expect(box.height).toBeGreaterThanOrEqual(24);
    }

    await page.getByRole("searchbox", { name: "Tìm ngành" }).fill("7480103");
    await search.getByRole("button", { name: "Tìm" }).click();
    await expect(page).toHaveURL(/q=7480103/);
    await expect(page.getByRole("cell", { name: "7480103", exact: true })).toBeVisible();
  });

  // Rà 02/12: ô chọn học kỳ/chuyên mục chiếm chỗ → ô "Tìm" bị ép còn ~40px (không gõ được); cột tên học phần còn 1 chữ/dòng
  for (const path of ["/quan-tri/lop-hoc-phan", "/quan-tri/hoc-phi", "/quan-tri/tin-tuc"]) {
    test(`${path}: ô Tìm đủ rộng để gõ, nút Lọc trong màn hình, trang không tràn ngang`, async ({ page }) => {
      await page.goto(path);
      const search = page.getByRole("search");
      const box = await search.getByRole("searchbox").boundingBox();
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(160);
      const loc = await search.getByRole("button", { name: "Lọc" }).boundingBox();
      expect((loc?.x ?? 0) + (loc?.width ?? 999)).toBeLessThanOrEqual(320);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      if (path === "/quan-tri/lop-hoc-phan") {
        const cell = await page.getByRole("row").nth(1).getByRole("cell").nth(1).boundingBox();
        expect(cell?.width ?? 0, "cột Học phần bị bóp").toBeGreaterThanOrEqual(160);
      }
    });
  }
});

/**
 * Rà 02/12: hộp thoại "Thêm sinh viên" cao ~750px, KHÔNG giới hạn chiều cao + không cuộn → trên iPhone SE (667px) nút
 * "Tạo tài khoản" nằm ngoài màn hình, không bấm được. Sửa ở DialogContent gốc (mọi hộp thoại): cao tối đa = màn hình − 2rem, tự cuộn.
 */
test.describe("hộp thoại trên điện thoại thấp (375×667)", () => {
  test.use({ viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true });

  test("Thêm sinh viên: hộp thoại nằm trong màn hình, cuộn tới được nút 'Tạo tài khoản'", async ({ page }) => {
    await page.goto("/quan-tri/nguoi-dung");
    const dialog = await openDialog(page, page.getByRole("button", { name: "Thêm sinh viên" }));
    const box = await dialog.boundingBox();
    expect(box?.y ?? -1).toBeGreaterThanOrEqual(0);
    expect((box?.y ?? 0) + (box?.height ?? 999)).toBeLessThanOrEqual(667);
    const submit = dialog.getByRole("button", { name: "Tạo tài khoản" });
    await submit.scrollIntoViewIfNeeded();
    await expect(submit).toBeInViewport({ ratio: 1 });
  });
});

test("bảng điều khiển + nhật ký", async ({ page }) => {
  await page.goto("/quan-tri");
  await expect(page.getByText("Lượt đăng ký", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Lượt đăng ký theo khóa" })).toBeVisible();
  await shot(page, "30-pdt-bang-dieu-khien");
  await page.goto("/quan-tri/nhat-ky?nhom=enrollment");
  await expect(page.getByRole("heading", { name: "Nhật ký hệ thống" })).toBeVisible();
  await shot(page, "31-pdt-nhat-ky");
});

test("v4: bảng điều khiển có dải chào (h1 'Xin chào' + câu dấu hiệu của check-guard), KPI có chip biểu tượng — Gđ 15", async ({ page }) => {
  await page.goto("/quan-tri");
  const hero = page.getByRole("main").getByRole("region", { name: /Xin chào/ });
  await expect(hero.getByRole("heading", { level: 1 })).toContainText("Xin chào");
  // scripts/check-guard.ts dò câu này để biết NỘI DUNG trang quản trị có lộ không — mất câu = guard đỏ
  await expect(hero).toContainText("Thiết lập học kỳ, mở lớp học phần");
  await expect(page.locator("h1")).toHaveCount(1);
  // dải chào PĐT KHÔNG lặp nhãn KPI (ui-v3.spec khoanh nhãn KPI trong <dl> — strict mode)
  await expect(hero.locator("dl")).toHaveCount(0);
  const kpis = page.getByRole("main").locator("dl").first().locator(":scope > div");
  await expect(kpis).toHaveCount(4);
  for (const kpi of await kpis.all()) {
    await expect(kpi.locator('svg[aria-hidden="true"]')).toHaveCount(1);
  }
  await expect(page.locator('main [data-slot="button"][data-variant="default"]').filter({ visible: true })).toHaveCount(0);
});

test("học phần: thêm → sửa → xóa qua hộp thoại", async ({ page }) => {
  await page.goto("/quan-tri/hoc-phan");
  const dialog = await openDialog(page, page.getByRole("button", { name: "Thêm học phần" }).first());
  await dialog.getByLabel("Mã học phần").fill("zzp101");
  await dialog.getByLabel("Số tín chỉ").fill("3");
  await dialog.getByLabel("Tên học phần").fill("Học phần kiểm thử E2E");
  await shot(page, "32-pdt-them-hoc-phan");
  await dialog.getByRole("button", { name: "Thêm học phần" }).click();
  await expect(page.getByText("Đã thêm học phần")).toBeVisible();

  await page.goto("/quan-tri/hoc-phan?q=ZZP101");
  await expect(page.getByRole("cell", { name: "ZZP101", exact: true }).first()).toBeVisible(); // mã tự viết hoa
  await page.getByRole("button", { name: "Sửa học phần ZZP101" }).click();
  await page.getByRole("dialog").getByLabel("Tên học phần").fill("Học phần kiểm thử E2E (đã sửa)");
  await page.getByRole("dialog").getByRole("button", { name: "Lưu thay đổi" }).click();
  // Chỉ tìm trong BẢNG: toast "ZZP101 — … (đã sửa)" cũng chứa chữ này → getByText trơn vi phạm strict mode
  // khi bảng cập nhật lúc toast còn hiện (chập chờn theo thời điểm, có từ v2 — phát hiện ở T7.01).
  await expect(page.getByRole("cell", { name: "Học phần kiểm thử E2E (đã sửa)" })).toBeVisible();

  await page.getByRole("button", { name: "Xóa học phần ZZP101" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Xóa học phần" }).click();
  await expect(page.getByText("Đã xóa học phần")).toBeVisible();
});

test("tin tức: đăng tin ẩn → thấy trong danh sách → xóa", async ({ page }) => {
  const title = "[E2E] Tin kiểm thử tự động của Ntt.site";
  await page.goto("/quan-tri/tin-tuc");
  await page.getByRole("button", { name: "Đăng tin" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Tiêu đề").fill(title);
  await dialog.getByLabel("Nội dung").fill("Đoạn 1\n\n- Mục A\n- Mục B\n\n<script>alert(1)</script>");
  await dialog.getByLabel("Hiển thị trên cổng công khai").uncheck();
  await dialog.getByRole("button", { name: "Đăng tin" }).click();
  await expect(page.getByText("Đã đăng tin")).toBeVisible();

  const row = page.getByRole("row").filter({ hasText: title });
  await expect(row).toContainText("Đang ẩn");
  await row.getByRole("button", { name: "Xóa tin này" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Xóa", exact: true }).click();
  await expect(page.getByText("Đã xóa tin này")).toBeVisible();
});

// Lỗi CÓ SẴN tìm ra khi quay video hướng dẫn (T8.01): ở 1280px ô "Hạn hủy" tràn ra ngoài hộp thoại, ô "Tên đợt" đè nút
// chọn "Học kỳ" — ô lưới mặc định min-width:auto nên ô ngày giờ gốc/nút chọn rộng hơn cột thì tràn sang cột bên.
test("hộp thoại tạo đợt đăng ký ở 1280px: các ô không tràn, không đè nhau", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/quan-tri/dot-dang-ky");
  const dialog = await openDialog(page, page.getByRole("button", { name: "Tạo đợt đăng ký" }).first());
  const box = (await dialog.boundingBox())!;
  const rows = [
    [dialog.getByRole("combobox", { name: "Học kỳ" }), dialog.getByLabel("Tên đợt")],
    [dialog.getByLabel("Mở lúc"), dialog.getByLabel("Đóng lúc"), dialog.getByLabel("Hạn hủy")],
  ];
  for (const row of rows) {
    const boxes = await Promise.all(row.map(async (l) => (await l.boundingBox())!));
    for (const [i, b] of boxes.entries()) {
      expect(b.x + b.width, `ô ${i + 1} tràn ra ngoài hộp thoại`).toBeLessThanOrEqual(box.x + box.width + 0.5);
      if (i > 0) expect(b.x, `ô ${i + 1} đè lên ô ${i}`).toBeGreaterThanOrEqual(boxes[i - 1].x + boxes[i - 1].width - 0.5);
    }
  }
  await page.keyboard.press("Escape");
});

test("các trang quản trị mở được hộp thoại (không lưu)", async ({ page }) => {
  await page.goto("/quan-tri/lop-hoc-phan");
  await page.getByRole("button", { name: "Mở lớp học phần" }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Thêm buổi" }).click();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Xóa buổi 2" })).toBeVisible();
  await shot(page, "33-pdt-mo-lop");
  await page.keyboard.press("Escape");

  await page.goto("/quan-tri/hoc-ky");
  await expect(page.getByText("Hiện tại", { exact: true })).toBeVisible();
  await page.goto("/quan-tri/dot-dang-ky");
  await expect(page.getByText("Đang mở", { exact: true }).first()).toBeVisible();
  await shot(page, "34-pdt-dot-dang-ky");

  await page.goto("/quan-tri/nguoi-dung?vai-tro=sinh-vien&q=2451010001");
  await page.getByRole("button", { name: "Sửa sinh viên 2451010001" }).click();
  await expect(page.getByRole("dialog")).toContainText("luật 1");
  await page.keyboard.press("Escape");
  await page.goto("/quan-tri/khoa-nganh");
  await expect(page.getByRole("heading", { name: /Ngành/ })).toBeVisible();
});
