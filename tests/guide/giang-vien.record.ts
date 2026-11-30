import { expect, test, type Locator } from "@playwright/test";
import { waitForHydration } from "../e2e/helpers";
import { GUIDE_AUTH, recordGuide } from "./recorder";

/**
 * KỊCH BẢN QUAY — GIẢNG VIÊN: nhập điểm (máy tính). Chỉ Lưu, KHÔNG bấm Khóa điểm (khóa là vĩnh viễn).
 * Điểm dòng đầu được đưa về giá trị cũ SAU khi dừng ghi (script bọc seed lại lần nữa).
 */
const BASE = process.env.GUIDE_BASE_URL ?? "http://localhost:3200";

test("nhap-diem-may", async ({ browser }) => {
  let inputs: Locator[] = [];
  let before: string[] = [];
  await recordGuide(
    browser,
    {
      id: "nhap-diem",
      device: "may",
      baseURL: BASE,
      storageState: GUIDE_AUTH.lecturer,
      startPath: "/giang-vien/lop-hoc-phan",
      ready: async (page) => waitForHydration(page.locator('a[href^="/giang-vien/lop-hoc-phan/"]').first()),
      restore: async (page) => {
        if (inputs.length === 0) return;
        for (const [i, input] of inputs.entries()) await input.fill(before[i]);
        await page.getByRole("button", { name: "Lưu điểm" }).click();
        await expect(page.getByText(/Đã lưu điểm|Không có thay đổi/).last()).toBeVisible();
      },
    },
    async (rec) => {
      const { page } = rec;
      await rec.step("chon-lop");
      await page.locator('a[href^="/giang-vien/lop-hoc-phan/"]').first().click();
      const save = page.getByRole("button", { name: "Lưu điểm" });
      await expect(save).toBeVisible();
      await waitForHydration(save);
      await rec.pause(1500);

      await rec.step("nhap");
      const row = page.getByRole("row").nth(1);
      inputs = [/^Chuyên cần — /, /^Giữa kỳ — /, /^Cuối kỳ — /].map((name) => row.getByRole("textbox", { name }));
      before = await Promise.all(inputs.map((i) => i.inputValue()));
      for (const [i, value] of ["10", "8,5", "7"].entries()) {
        await rec.type(inputs[i], value);
        await rec.pause(250);
      }
      await expect(page.getByText("Chưa lưu")).toBeVisible();
      await rec.point(page.getByText("Chưa lưu")); // không đặt con trỏ lên ô TK/điểm chữ (che mất số vừa tính)
      await rec.pause(1800);

      await rec.step("luu");
      await save.click();
      const saved = page.getByText(/Đã lưu điểm 1 sinh viên/).first();
      await expect(saved).toBeVisible();
      // KHÔNG hover "Khóa điểm": nút bị vô hiệu (lớp chưa đủ điểm) không nhận chuột → hover chờ mãi
      await rec.point(saved);
      await rec.pause(2200);
    },
  );
});
