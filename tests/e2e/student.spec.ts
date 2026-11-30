import { expect, test } from "@playwright/test";
import { AUTH, cancelAllEnrollments, shot, waitForHydration } from "./helpers";

/**
 * Luồng chính của khóa luận: sinh viên đăng ký → xem cảnh báo → gửi → hủy (HOÀN TÁC, không đổi dữ liệu demo).
 * Dữ liệu seed cố định: SE3005-02 (Thứ 6 tiết 1–3) trùng giờ IT3301-01 (Thứ 6 tiết 1–3); SE3006-01 đã đầy.
 */
test.use({ storageState: AUTH.student });

test("đăng ký học phần: xem trước luật, gửi, hủy", async ({ page }) => {
  await page.goto("/sinh-vien/dang-ky-hoc-phan");
  await expect(page.getByRole("status").filter({ hasText: "đang mở" })).toBeVisible();
  await shot(page, "10-sv-dang-ky-ban-dau");

  // Lớp đã đầy → không "Chọn" được, thay bằng "Vào hàng chờ" (luật 6 + danh sách chờ T5.05)
  await expect(page.getByRole("button", { name: "Chọn lớp SE3006-01" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Vào danh sách chờ lớp SE3006-01" })).toBeVisible();

  // Chọn SE3005-02 → thanh tín chỉ +3
  await page.getByRole("button", { name: "Chọn lớp SE3005-02" }).click();
  await expect(page.getByText("(đang chọn +3)")).toBeVisible();

  // Lớp IT3301-01 trùng giờ với lớp đang chọn → chip "Trùng lịch" NGAY trên trình duyệt (luật 3)
  const clash = page.locator("li").filter({ has: page.getByRole("button", { name: "Chọn lớp IT3301-01" }) });
  await expect(clash.getByText("Trùng lịch", { exact: true })).toBeVisible();
  await shot(page, "11-sv-canh-bao-trung-lich");

  // Bố cục chia đôi (≥ 1280px, T7.03): TKB xem trước nằm CẠNH danh sách và cập nhật ngay — không phải mở tab
  const preview = page.getByRole("complementary", { name: "Thời khóa biểu xem trước" });
  await expect(preview.getByRole("table", { name: "Thời khóa biểu tuần" })).toContainText("SE3005");
  // tab vẫn có trong DOM (dùng dưới 1280px) nhưng ẩn ở 1440px
  await expect(page.locator('[role="tab"]', { hasText: "Thời khóa biểu" })).toHaveCount(1);
  await expect(page.getByRole("tab", { name: /Thời khóa biểu/ })).toBeHidden();
  await shot(page, "12-sv-tkb-xem-truoc");

  // Gửi → hộp xác nhận → server kiểm tra lại → kết quả từng lớp
  await page.getByRole("button", { name: "Đăng ký 1 lớp" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Gửi đăng ký" }).click();
  const results = page.getByRole("region", { name: "Kết quả đăng ký" });
  try {
    await expect(results).toContainText("SE3005-02");
    await expect(results).toContainText("Đã đăng ký");
    await expect(results).toBeFocused(); // khối kết quả nhận focus → trình đọc màn hình đọc ngay
    await expect(preview).toContainText("Vừa đăng ký"); // lớp vừa đăng ký được đánh dấu trên TKB xem trước
    // có hiệu ứng vào khi KHÔNG giảm chuyển động (ca giảm chuyển động ở ui-v3.spec)
    const cell = preview.locator("[data-highlight]").filter({ visible: true }).first();
    expect(await cell.evaluate((el) => getComputedStyle(el).animationName)).not.toBe("none");
    await shot(page, "13-sv-ket-qua-dang-ky");
  } catch (error) {
    await cancelAllEnrollments(page); // hoàn tác trước khi báo lỗi — không để sót lớp cho các ca sau
    throw error;
  }

  // Hủy (hoàn tác)
  await page.getByRole("tab", { name: /Đã đăng ký \(1\)/ }).click();
  await page.getByRole("tabpanel").getByRole("button", { name: "Hủy đăng ký" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Hủy đăng ký" }).click();
  await expect(page.getByText(/Đã hủy lớp SE3005-02/)).toBeVisible();
  await expect(page.getByRole("tab", { name: /Đã đăng ký \(0\)/ })).toBeVisible();

  // Thông báo cá nhân (T4.07): đăng ký + hủy → 2 thông báo chưa đọc trên chuông
  await page.reload();
  const bell = page.getByRole("button", { name: /^Thông báo: \d+ chưa đọc$/ });
  await expect(bell).toBeVisible();
  await bell.click();
  await expect(page.getByRole("menuitem", { name: /Đã đăng ký lớp SE3005-02/ })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /Đã hủy đăng ký lớp SE3005-02/ })).toBeVisible();
  await shot(page, "16-sv-chuong-thong-bao");
  await page.getByRole("menuitem", { name: "Xem tất cả" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Thông báo của tôi" })).toBeVisible();
  await page.getByRole("button", { name: "Đánh dấu đã đọc tất cả" }).click();
  await expect(page.getByText(/Đã đánh dấu \d+ thông báo là đã đọc/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Thông báo", exact: true })).toBeVisible();
});

test("thời khóa biểu, kết quả học tập, tiến độ CTĐT, tài khoản", async ({ page }) => {
  await page.goto("/sinh-vien/thoi-khoa-bieu");
  await expect(page.getByText("Chưa có lịch học")).toBeVisible();

  await page.goto("/sinh-vien/ket-qua");
  await expect(page.getByText("Điểm TB tích lũy (hệ 4)")).toBeVisible();
  await expect(page.getByText(/Xếp loại:/)).toBeVisible();
  await shot(page, "14-sv-ket-qua-hoc-tap");

  await page.goto("/sinh-vien/chuong-trinh");
  // Bản đồ tuyến + lộ trình tốt nghiệp (T5.03): SV demo khóa 2024 ở HK6 → dự kiến HK8 = HK2 2027–2028, chuỗi găng tới khóa luận
  await expect(page.getByText("Dự kiến tốt nghiệp HK2 2027–2028")).toBeVisible();
  await expect(page.getByText("SE3008 → SE4003 → SE4999")).toBeVisible();
  await page.getByRole("button", { name: /^SE3005 Kiểm thử phần mềm/ }).click();
  await expect(page.getByText("Có thể lùi 1 học kỳ")).toBeVisible();
  await page.getByRole("button", { name: "Nếu học trễ 1 kỳ?" }).click();
  await expect(page.getByText("Không ảnh hưởng — vẫn tốt nghiệp đúng dự kiến.")).toBeVisible();
  await page.getByRole("button", { name: /^SE3008 Đồ án chuyên ngành 1/ }).click();
  await page.getByRole("button", { name: "Nếu học trễ 1 kỳ?" }).click();
  await expect(page.getByText("Tốt nghiệp trễ 1 học kỳ (HK1 2028–2029).")).toBeVisible();
  await shot(page, "17-sv-ban-do-ctdt");
  await page.getByRole("tab", { name: "Danh sách" }).click();
  await expect(page.getByText("Tín chỉ đã tích lũy")).toBeVisible();
  await expect(page.getByText("Học kỳ hiện tại")).toBeVisible();
  await shot(page, "15-sv-tien-do-ctdt");

  await page.goto("/sinh-vien/tai-khoan");
  await expect(page.getByText("2451010001").first()).toBeVisible();
  // Đổi mật khẩu: kiểm tra phía client (không gửi lên server)
  await page.getByLabel("Mật khẩu hiện tại").fill("LoTrinh@2026");
  await page.getByLabel("Mật khẩu mới", { exact: true }).fill("ngan");
  await page.getByLabel("Nhập lại mật khẩu mới").fill("khac");
  await page.getByRole("button", { name: "Đổi mật khẩu" }).click();
  await expect(page.getByText("Mật khẩu mới tối thiểu 8 ký tự.")).toBeVisible();
});

test("v4: nút Bỏ chọn nói rõ lớp nào, không aria-pressed (Gđ 15, red team #20)", async ({ page }) => {
  await page.goto("/sinh-vien/dang-ky-hoc-phan");
  const pick = page.getByRole("button", { name: "Chọn lớp IT3201-03" });
  await waitForHydration(pick);
  await pick.click(); // chỉ CHỌN, không gửi → không đổi dữ liệu
  const unpick = page.getByRole("button", { name: "Bỏ chọn lớp IT3201-03", exact: true });
  await expect(unpick).toBeVisible();
  // nút Chọn / Bỏ chọn là 2 nút KHÁC NHAU thay chỗ nhau (không phải 1 nút bật/tắt) → không mang aria-pressed
  await expect(unpick).not.toHaveAttribute("aria-pressed");
  await expect(page.locator("li").filter({ hasText: "IT3201-03" }).filter({ has: unpick }).first()).toBeVisible();
  await unpick.click();
  await expect(pick).toBeVisible();
  await expect(pick).not.toHaveAttribute("aria-pressed");
});

test("sinh viên không vào được khu quản trị", async ({ page }) => {
  await page.goto("/quan-tri");
  await expect(page).toHaveURL(/\/sinh-vien$/);
});

test("xếp TKB tự động: sở thích → 5 phương án → áp dụng vào danh sách đang chọn (T5.04)", async ({ page }) => {
  await page.goto("/sinh-vien/dang-ky-hoc-phan");
  await page.getByRole("tab", { name: "Xếp tự động" }).click();
  const region = page.getByRole("region", { name: "Phương án xếp lịch" });
  await expect(region.getByRole("heading", { name: /Phương án 1/ })).toBeVisible();
  // SE3006 chỉ còn lớp Thứ 6 (SE3006-01 đầy) → không thể trống Thứ 6, hệ thống nói rõ thay vì lặng lẽ bỏ qua
  await page.getByLabel("Thứ muốn để trống").selectOption("6");
  await expect(region.getByText(/Không trống được Thứ 6/).first()).toBeVisible();
  await page.getByLabel("Thứ muốn để trống").selectOption("2");
  await expect(region.locator("li").first()).toContainText("Trống Thứ 2");
  await shot(page, "18-sv-xep-tkb-tu-dong");
  await page.getByRole("button", { name: "Áp dụng phương án 1" }).click();
  // ≥ 1280px: phương án đổ thẳng vào TKB xem trước bên phải (không đổi tab); thanh tín chỉ cộng các lớp đang chọn
  // (chưa gửi → không đổi dữ liệu)
  await expect(page.getByText("(đang chọn +14)")).toBeVisible();
  const preview = page.getByRole("complementary", { name: "Thời khóa biểu xem trước" });
  await expect(preview).toBeInViewport();
  expect(await preview.getByRole("cell").count(), "5 lớp của phương án phải có trên TKB xem trước").toBeGreaterThanOrEqual(5);
});

// Lỗi CÓ SẴN tìm ra khi quay video hướng dẫn (T8.01): 1280–1439px trang đăng ký chia đôi (T7.03) mà "Xếp tự động" vẫn
// chia 2 cột theo bề rộng MÀN HÌNH → cột phương án ~1 chữ/dòng, lưới mini đè lên tiêu đề "Phương án 1".
test("xếp TKB tự động ở 1280px: phương án không bị bóp, lưới mini không đè tiêu đề", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/sinh-vien/dang-ky-hoc-phan");
  await page.getByRole("tab", { name: "Xếp tự động" }).click();
  const region = page.getByRole("region", { name: "Phương án xếp lịch" });
  const heading = region.getByRole("heading", { name: /Phương án 1/ });
  await expect(heading).toBeVisible();
  const first = region.locator("li").first();
  const [h, grid] = await Promise.all([heading.boundingBox(), first.getByRole("img", { name: "Lưới thời khóa biểu phương án 1" }).boundingBox()]);
  expect(h!.width, "cột chữ của phương án quá hẹp").toBeGreaterThanOrEqual(200);
  const overlap = h!.x < grid!.x + grid!.width && grid!.x < h!.x + h!.width && h!.y < grid!.y + grid!.height && grid!.y < h!.y + h!.height;
  expect(overlap, "lưới mini đè lên tiêu đề phương án").toBe(false);
});

test("danh sách chờ: lớp đầy → vào hàng chờ → thấy vị trí → rời (T5.05)", async ({ page }) => {
  await page.goto("/sinh-vien/dang-ky-hoc-phan");
  await page.getByRole("button", { name: "Vào danh sách chờ lớp SE3006-01" }).click();
  await expect(page.getByText(/Đã vào danh sách chờ lớp SE3006-01/)).toBeVisible();
  const row = page.locator("li").filter({ has: page.getByText("SE3006-01", { exact: true }) });
  await expect(row.getByText("Đang chờ · vị trí 1/1")).toBeVisible();
  await shot(page, "19-sv-danh-sach-cho");
  await page.getByRole("button", { name: "Rời danh sách chờ lớp SE3006-01" }).click();
  await expect(page.getByText(/Đã rời danh sách chờ lớp SE3006-01/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Vào danh sách chờ lớp SE3006-01" })).toBeVisible();
});
