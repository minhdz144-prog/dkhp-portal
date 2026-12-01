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

test("v4: tổng quan GV có dải chào (lời chào h1 + 3 số liệu) — Gđ 15", async ({ page }) => {
  await page.goto("/giang-vien");
  const hero = page.getByRole("main").getByRole("region", { name: /Xin chào/ });
  await expect(hero.getByRole("heading", { level: 1 })).toContainText("Xin chào");
  for (const label of ["Lớp đang dạy", "Hôm nay", "Chưa khóa điểm"]) {
    await expect(hero.getByRole("term").filter({ hasText: label })).toBeVisible();
  }
  await expect(page.locator("h1")).toHaveCount(1);
  // số lớp đang dạy = số thẻ lớp chưa hủy ở trang Lớp học phần
  const taught = Number((await hero.getByRole("definition").first().innerText()).match(/\d+/)?.[0]);
  await page.goto("/giang-vien/lop-hoc-phan");
  const cards = page.locator('a[href^="/giang-vien/lop-hoc-phan/"]');
  await expect(cards.first()).toBeVisible();
  const cancelled = await cards.filter({ hasText: "Đã hủy" }).count();
  expect(taught).toBe((await cards.count()) - cancelled);
});

test("v4: trang lớp có thanh tiến độ 'Đã nhập điểm' khớp số SV đủ điểm — Gđ 15", async ({ page }) => {
  await page.goto("/giang-vien/lop-hoc-phan");
  await page.locator('a[href^="/giang-vien/lop-hoc-phan/"]').first().click();
  const bar = page.getByRole("progressbar", { name: "Đã nhập điểm" });
  await expect(bar).toBeVisible();
  const summary = (await page.getByText(/^Đủ điểm \d+\/\d+/).innerText()).match(/Đủ điểm (\d+)\/(\d+)/)!;
  await expect(bar).toHaveAttribute("aria-valuenow", summary[1]);
  await expect(bar).toHaveAttribute("aria-valuemax", summary[2]);
  // thanh nằm NGOÀI bảng điểm (row nth(1) vẫn là SV đầu tiên — lecturer.spec/giang-vien.record)
  expect(await bar.evaluate((el) => !!el.closest("table"))).toBe(false);
});

// Gđ 16 (T16.06 — A5): thẻ lớp có 2 thanh — thanh thứ 2 trước đây KHÔNG nhãn (chữ "đã có điểm" ở dòng dưới) → nhãn ngay trên
// thanh + progressbar có tên; thẻ vẫn là 1 liên kết duy nhất (hợp đồng Gđ 15)
test("A5: thẻ lớp — thanh 'Đã có điểm' có nhãn + giá trị khớp chữ", async ({ page }) => {
  await page.goto("/giang-vien/lop-hoc-phan");
  const card = page.locator('a[href^="/giang-vien/lop-hoc-phan/"]').first();
  const bar = card.getByRole("progressbar", { name: "Đã có điểm" });
  await expect(bar).toBeVisible();
  const [, graded, total] = (await card.getByText(/^Đã có điểm \d+\/\d+$/).innerText()).match(/(\d+)\/(\d+)/)!;
  await expect(bar).toHaveAttribute("aria-valuenow", graded!);
  await expect(bar).toHaveAttribute("aria-valuemax", total!);
  const [label, barBox] = await Promise.all([card.getByText(/^Đã có điểm \d+\/\d+$/).boundingBox(), bar.boundingBox()]);
  expect(label!.y + label!.height, "nhãn nằm NGAY TRÊN thanh").toBeLessThanOrEqual(barBox!.y + 1);
  expect(barBox!.y - (label!.y + label!.height)).toBeLessThan(12);
});

test("lịch dạy", async ({ page }) => {
  await page.goto("/giang-vien/lich-day");
  await expect(page.getByText("Tuần học hiện tại")).toBeVisible();
  await shot(page, "22-gv-lich-day");
});
