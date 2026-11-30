import { expect, test } from "@playwright/test";
import { AUTH, shot } from "./helpers";

test.use({ storageState: AUTH.lecturer });

test("giảng viên: lớp được phân công → nhập điểm (tính ngay) → lưu → hoàn tác", async ({ page }) => {
  await page.goto("/giang-vien/lop-hoc-phan");
  await shot(page, "20-gv-lop-hoc-phan");
  await page.locator('a[href^="/giang-vien/lop-hoc-phan/"]').first().click();
  await expect(page.getByRole("link", { name: /^Xuất CSV/ })).toBeVisible(); // T4.06: liên kết tải từ server

  // Dòng sinh viên đầu tiên (dòng 0 là tiêu đề bảng)
  const row = page.getByRole("row").nth(1);
  const cc = row.getByRole("textbox", { name: /^Chuyên cần — / });
  const gk = row.getByRole("textbox", { name: /^Giữa kỳ — / });
  const ck = row.getByRole("textbox", { name: /^Cuối kỳ — / });
  const before = [await cc.inputValue(), await gk.inputValue(), await ck.inputValue()];

  // 10 · 8 · 7 → TK = 1,0 + 2,4 + 4,2 = 7,6 (điểm B) — tính NGAY trên trình duyệt; nhận dấu phẩy "8,0"
  await cc.fill("10");
  await gk.fill("8,0");
  await ck.fill("7");
  await expect(row).toContainText("7.6");
  await expect(row).toContainText("B");
  await expect(page.getByText("Chưa lưu")).toBeVisible();
  await expect(page.getByRole("button", { name: "Khóa điểm" })).toBeDisabled(); // chưa lưu / chưa đủ điểm → không khóa được
  await shot(page, "21-gv-nhap-diem");

  // Điểm sai → báo lỗi, không lưu
  await ck.fill("11");
  await page.getByRole("button", { name: "Lưu điểm" }).click();
  await expect(page.getByText(/dòng điểm không hợp lệ/)).toBeVisible();

  await ck.fill("7");
  await page.getByRole("button", { name: "Lưu điểm" }).click();
  await expect(page.getByText(/Đã lưu điểm 1 sinh viên/)).toBeVisible();

  // Hoàn tác về giá trị ban đầu
  await cc.fill(before[0]);
  await gk.fill(before[1]);
  await ck.fill(before[2]);
  await page.getByRole("button", { name: "Lưu điểm" }).click();
  await expect(page.getByText(/Đã lưu điểm|Không có thay đổi/).last()).toBeVisible();
});

test("lịch dạy", async ({ page }) => {
  await page.goto("/giang-vien/lich-day");
  await expect(page.getByText("Tuần học hiện tại")).toBeVisible();
  await shot(page, "22-gv-lich-day");
});
