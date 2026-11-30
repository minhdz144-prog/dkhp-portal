import { expect, test, type Page } from "@playwright/test";
import { openDialog, waitForHydration } from "../e2e/helpers";
import { GUIDE_AUTH, recordGuide } from "./recorder";
import { testkit } from "../../scripts/lib/testkit";

/**
 * KỊCH BẢN QUAY — PHÒNG ĐÀO TẠO (máy tính). Dữ liệu tạo trong video đều XÓA ĐƯỢC qua giao diện (red team RT6):
 *   - đợt đăng ký SẮP MỞ (backend chỉ chặn xóa đợt đang mở);
 *   - lớp mới CHƯA có sinh viên.
 * Xóa ở `restore` (sau khi dừng ghi); script bọc seed lại lần nữa làm lưới an toàn.
 * Seed cố định: SE3005-02 học Thứ 6 tiết 1–3 phòng A.103; GV Phạm Thành Kiên rảnh Thứ 6 tiết 1–3.
 */

const BASE = process.env.GUIDE_BASE_URL ?? "http://localhost:3200";
const PERIOD = "Đợt 2 — đăng ký bổ sung HK2 2026–2027";
const NEW_CLASS = "SE3005-03";

/**
 * Hoàn tác: xóa dữ liệu video vừa tạo. Danh sách stream SAU Suspense → phải chờ tải xong rồi mới đếm (bản đầu đếm ngay sau
 * `goto` → được 0 → bỏ qua → lớp SE3005-03 lọt sang các video sinh viên quay sau; phát hiện khi rà khung, T8.01).
 */
async function deleteIfPresent(page: Page, url: string, buttonName: string) {
  await page.goto(url);
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("main").getByRole("table").or(page.getByText(/Chưa có|Không tìm thấy/)).first()).toBeVisible();
  const del = page.getByRole("button", { name: buttonName });
  if ((await del.count()) > 0) {
    await waitForHydration(del.first());
    await openDialog(page, del.first());
    await page.getByRole("dialog").getByRole("button", { name: "Xóa", exact: true }).click();
    // Gđ 15: tải lại NGAY sau khi bấm có thể hủy Server Action xóa giữa chừng (video v4 lần đầu để sót "Đợt 2" → các take
    // sinh viên sau đó hỏng dây chuyền) → chờ hộp thoại đóng = action đã xong
    await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 15_000 });
  }
  await page.reload();
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("main").getByRole("table").or(page.getByText(/Chưa có|Không tìm thấy/)).first()).toBeVisible();
  await expect(del, `hoàn tác chưa xóa được (${buttonName})`).toHaveCount(0);
}

test("mo-dot-dang-ky-may", async ({ browser }) => {
  await recordGuide(
    browser,
    {
      id: "mo-dot-dang-ky",
      device: "may",
      baseURL: BASE,
      storageState: GUIDE_AUTH.admin,
      startPath: "/quan-tri/dot-dang-ky",
      ready: async (page) => waitForHydration(page.getByRole("button", { name: "Tạo đợt đăng ký" }).first()),
      restore: (page) => deleteIfPresent(page, "/quan-tri/dot-dang-ky", `Xóa đợt “${PERIOD}”`),
    },
    async (rec) => {
      const { page } = rec;
      await rec.step("tao");
      const dialog = await openDialog(page, page.getByRole("button", { name: "Tạo đợt đăng ký" }).first());
      await rec.pause(700);
      await rec.type(dialog.getByLabel("Tên đợt"), PERIOD);
      await rec.pause(600);

      await rec.step("thoi-gian");
      await dialog.getByLabel("Mở lúc").click();
      await dialog.getByLabel("Mở lúc").fill("2027-01-04T08:00");
      await rec.pause(400);
      await dialog.getByLabel("Đóng lúc").click();
      await dialog.getByLabel("Đóng lúc").fill("2027-01-10T17:00");
      await rec.pause(400);
      await dialog.getByLabel("Hạn hủy").click();
      await dialog.getByLabel("Hạn hủy").fill("2027-01-08T17:00");
      await rec.pause(400);
      await dialog.getByLabel("Khóa 2024").check();
      await rec.pause(1200);

      await rec.step("luu");
      await dialog.getByRole("button", { name: "Tạo đợt", exact: true }).click();
      await expect(page.getByText("Đã tạo đợt đăng ký")).toBeVisible();
      const row = page.getByRole("row").filter({ hasText: PERIOD });
      await expect(row).toContainText("Sắp mở");
      await rec.point(row.getByText("Sắp mở"));
      await rec.pause(2400);
    },
  );
});

test("lop-hoc-phan-may", async ({ browser }) => {
  await recordGuide(
    browser,
    {
      id: "lop-hoc-phan",
      device: "may",
      baseURL: BASE,
      storageState: GUIDE_AUTH.admin,
      startPath: "/quan-tri/lop-hoc-phan",
      ready: async (page) => waitForHydration(page.getByRole("button", { name: "Mở lớp học phần" }).first()),
      restore: (page) => deleteIfPresent(page, `/quan-tri/lop-hoc-phan?q=${NEW_CLASS}`, `Xóa lớp ${NEW_CLASS}`),
    },
    async (rec) => {
      const { page } = rec;
      await rec.step("mo-hop-thoai");
      const dialog = await openDialog(page, page.getByRole("button", { name: "Mở lớp học phần" }).first());
      await rec.pause(600);
      await dialog.getByRole("combobox", { name: "Học phần" }).click();
      await page.getByRole("option", { name: /^SE3005 — / }).click();
      await expect(dialog.getByLabel("Mã lớp")).toHaveValue("SE3005-01");
      await rec.pause(700);
      await rec.type(dialog.getByLabel("Mã lớp"), NEW_CLASS);
      await rec.pause(500);

      await rec.step("xep-lich");
      await dialog.getByRole("combobox", { name: "Giảng viên" }).click();
      await page.getByRole("option", { name: /Phạm Thành Kiên/ }).click();
      await rec.pause(400);
      await dialog.getByRole("combobox", { name: "Thứ" }).click();
      await page.getByRole("option", { name: "Thứ 6" }).click();
      await rec.pause(400);
      await rec.type(dialog.getByLabel("Phòng"), "A.103");
      await rec.pause(900);

      await rec.step("bao-trung");
      await dialog.getByRole("button", { name: "Mở lớp", exact: true }).click();
      const clash = dialog.getByText(/Phòng A\.103 đã có lớp SE3005-02/);
      await expect(clash).toBeVisible();
      await rec.point(clash); // mép trái: con trỏ không che chữ báo trùng
      await rec.pause(2600);

      await rec.step("luu");
      await rec.type(dialog.getByLabel("Phòng"), "B.205");
      await rec.pause(500);
      await dialog.getByRole("button", { name: "Mở lớp", exact: true }).click();
      await expect(page.getByText("Đã mở lớp học phần")).toBeVisible();
      await expect(dialog).toBeHidden();
      await rec.pause(2200);
    },
  );
});

test("phan-bo-nguyen-vong-may", async ({ browser }) => {
  test.setTimeout(240_000);
  // Đợt nguyện vọng ĐÃ ĐÓNG có sẵn nguyện vọng của 10 SV (testkit, tag "guide"); số công cộng giả có ngay → không phải chờ
  testkit("preference-undo", "--tag", "guide");
  const demo = testkit<{ periodId: string }>("preference-demo", "--state", "closed", "--tag", "guide");
  await recordGuide(
    browser,
    {
      id: "phan-bo-nguyen-vong",
      device: "may",
      baseURL: BASE,
      storageState: GUIDE_AUTH.admin,
      startPath: `/quan-tri/dot-nguyen-vong/${demo.periodId}`,
      ready: async (page) => waitForHydration(page.getByRole("region", { name: "Chạy thử" }).getByRole("button", { name: "Chạy thử" })),
      restore: async () => {
        testkit("preference-undo", "--tag", "guide");
      },
    },
    async (rec) => {
      const { page } = rec;
      await rec.step("chay-thu");
      const dry = page.getByRole("region", { name: "Chạy thử" });
      await dry.getByRole("button", { name: "5 lần" }).click();
      await rec.pause(500);
      await dry.getByRole("button", { name: "Chạy thử" }).click();
      await expect(dry.getByText(/^Đã chạy \d+\/5 lần/)).toBeVisible({ timeout: 30_000 });
      await dry.getByRole("table").scrollIntoViewIfNeeded();
      // Gđ 15: rút các khoảng dừng (video v4 dài 45,4 s > trần 45 s của guide.test — thời gian tính/ghi của máy chủ dao động)
      await rec.pause(1700);

      await rec.step("chot");
      await page.getByRole("button", { name: "Chốt danh sách" }).scrollIntoViewIfNeeded();
      await page.getByRole("button", { name: "Chốt danh sách" }).click();
      await rec.pause(900);
      await page.getByRole("dialog").getByRole("button", { name: "Chốt danh sách" }).click();
      await expect(page.getByRole("heading", { name: /^Danh sách đã chốt/ })).toBeVisible();
      await rec.pause(1400);

      await rec.step("phan-bo");
      await page.getByRole("button", { name: "Phân bổ chính thức" }).click();
      await rec.pause(900);
      await page.getByRole("dialog").getByRole("button", { name: "Phân bổ chính thức" }).click();
      const write = page.getByRole("button", { name: "Ghi kết quả" });
      await expect(write).toBeVisible({ timeout: 60_000 });
      await rec.pause(1500);

      await rec.step("ghi");
      await waitForHydration(write);
      await write.click();
      await expect(page.getByText(/Đã ghi xong lúc/)).toBeVisible({ timeout: 180_000 });
      await rec.pause(1500);

      await rec.step("kiem-toan");
      const audit = page.getByRole("region", { name: "Kiểm toán" });
      await audit.scrollIntoViewIfNeeded();
      await audit.getByRole("button", { name: "Kiểm toán" }).click();
      await expect(audit.getByLabel("Khớp", { exact: true })).toHaveCount(6, { timeout: 60_000 });
      await rec.pause(1900);
    },
  );
});
