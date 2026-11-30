import { expect, test, type Page } from "@playwright/test";
import { cancelAllEnrollments, DEMO, waitForHydration } from "../e2e/helpers";
import { GUIDE_AUTH, recordGuide, type GuideDevice } from "./recorder";
import { testkit } from "../../scripts/lib/testkit";

/**
 * KỊCH BẢN QUAY — SINH VIÊN (6 chức năng × máy tính + điện thoại). Tên take = `<id>-<thiết bị>` → quay lại 1 take:
 * `npm run guide:record -- --grep dang-ky-hoc-phan-may`.
 * Dữ liệu seed cố định: SE3005-02 trùng giờ IT3301-01; SE3006-01 đã đầy;
 * SV demo 2451010001 chưa đăng ký gì. Mọi thay đổi được hoàn tác SAU khi dừng ghi (script bọc seed lại lần nữa).
 * `rec.step(id)` PHẢI theo đúng thứ tự `steps` trong src/lib/guide/content.ts (vitest kiểm).
 */

const BASE = process.env.GUIDE_BASE_URL ?? "http://localhost:3200";
const DEVICES: GuideDevice[] = ["may", "dt"];

const board = (page: Page) => ({
  status: page.getByRole("status").filter({ hasText: "đang mở" }),
  choose: (code: string) => page.getByRole("button", { name: `Chọn lớp ${code}`, exact: true }),
  tab: (name: RegExp | string) => page.getByRole("tab", { name }),
});

async function boardReady(page: Page) {
  await expect(board(page).status).toBeVisible();
  await waitForHydration(board(page).choose("SE3005-02"));
}

/** Đăng ký sẵn (KHÔNG quay) các lớp không trùng lịch — cho video thời khóa biểu (TKB SV demo ban đầu trống). */
async function enrollFour(page: Page) {
  await page.goto("/sinh-vien/dang-ky-hoc-phan");
  await boardReady(page);
  for (const code of ["SE3005-01", "SE3006-02", "SE3007-01", "SE3008-02"]) await board(page).choose(code).click();
  await page.getByRole("button", { name: "Đăng ký 4 lớp" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Gửi đăng ký" }).click();
  await expect(page.getByRole("region", { name: "Kết quả đăng ký" })).toContainText("Đăng ký thành công 4 lớp");
}

for (const device of DEVICES) {
  const mobile = device === "dt";

  test(`dang-nhap-${device}`, async ({ browser }) => {
    await recordGuide(
      browser,
      {
        id: "dang-nhap",
        device,
        baseURL: BASE,
        startPath: "/",
        ready: async (page) =>
          waitForHydration(mobile ? page.getByRole("button", { name: "Mở menu" }) : page.getByRole("banner").getByRole("link", { name: "Đăng nhập" })),
      },
      async (rec) => {
        const { page } = rec;
        await rec.step("mo-trang");
        if (mobile) {
          await page.getByRole("button", { name: "Mở menu" }).click();
          await rec.pause(600);
          await page.getByRole("dialog").getByRole("link", { name: "Đăng nhập" }).click();
        } else {
          await page.getByRole("banner").getByRole("link", { name: "Đăng nhập" }).click();
        }
        const username = page.getByLabel("Mã sinh viên / Mã giảng viên");
        await waitForHydration(username);
        await rec.pause(900);

        await rec.step("nhap-ma");
        await rec.type(username, DEMO.student);
        await rec.pause(600);

        await rec.step("nhap-mat-khau");
        await rec.fillSecret(page.getByLabel("Mật khẩu", { exact: true }), DEMO.password);
        await rec.pause(900);

        await rec.step("vao-tong-quan");
        await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
        await expect(page).toHaveURL(/\/sinh-vien$/);
        await expect(page.getByRole("heading", { level: 1 })).toContainText("Xin chào");
        await expect(page.getByRole("heading", { name: "Lịch đăng ký của trường" })).toBeVisible();
        await rec.pause(2200);
      },
    );
  });

  test(`dang-ky-hoc-phan-${device}`, async ({ browser }) => {
    await recordGuide(
      browser,
      {
        id: "dang-ky-hoc-phan",
        device,
        baseURL: BASE,
        storageState: GUIDE_AUTH.student,
        startPath: "/sinh-vien/dang-ky-hoc-phan",
        ready: boardReady,
        restore: cancelAllEnrollments,
      },
      async (rec) => {
        const { page } = rec;
        const b = board(page);
        await rec.step("xem-dot");
        await rec.point(b.status);
        await rec.pause(1500);

        await rec.step("chon-lop");
        await b.choose("SE3005-02").click();
        await expect(page.getByText("(đang chọn +3)")).toBeVisible();
        await rec.pause(500);
        const clash = page.locator("li").filter({ has: b.choose("IT3301-01") }).getByText("Trùng lịch", { exact: true });
        await clash.scrollIntoViewIfNeeded();
        await rec.point(clash);
        await rec.pause(1800);

        await rec.step("xem-tkb");
        if (mobile) {
          // dưới 1280px thẻ chỉ ghi "…hiển thị ngay bên dưới"; lưới thật là khối complementary ngay sau
          await b.tab(/^Thời khóa biểu/).click();
          const preview = page.getByRole("complementary", { name: "Thời khóa biểu xem trước" });
          await expect(preview).toContainText("SE3005");
          await preview.scrollIntoViewIfNeeded();
        } else {
          await rec.point(page.getByRole("complementary", { name: "Thời khóa biểu xem trước" }).getByRole("table", { name: "Thời khóa biểu tuần" }).getByText("SE3005").first());
        }
        await rec.pause(1800);

        await rec.step("gui");
        await page.getByRole("button", { name: "Đăng ký 1 lớp" }).click();
        await rec.pause(900);
        await page.getByRole("dialog").getByRole("button", { name: "Gửi đăng ký" }).click();
        await expect(page.getByRole("region", { name: "Kết quả đăng ký" })).toContainText("Đã đăng ký");
        await rec.pause(2000);

        await rec.step("huy");
        await b.tab(/Đã đăng ký \(1\)/).click();
        await rec.pause(700);
        await page.getByRole("tabpanel").getByRole("button", { name: "Hủy đăng ký" }).click();
        await rec.pause(700);
        await page.getByRole("dialog").getByRole("button", { name: "Hủy đăng ký" }).click();
        await expect(page.getByText(/Đã hủy lớp SE3005-02/).first()).toBeVisible();
        await rec.pause(1200);
      },
    );
  });

  test(`xep-tkb-tu-dong-${device}`, async ({ browser }) => {
    await recordGuide(
      browser,
      {
        id: "xep-tkb-tu-dong",
        device,
        baseURL: BASE,
        storageState: GUIDE_AUTH.student,
        startPath: "/sinh-vien/dang-ky-hoc-phan",
        ready: boardReady,
      },
      async (rec) => {
        const { page } = rec;
        const region = page.getByRole("region", { name: "Phương án xếp lịch" });
        await rec.step("mo-tab");
        await board(page).tab("Xếp tự động").click();
        await expect(region.getByRole("heading", { name: /Phương án 1/ })).toBeVisible();
        await rec.pause(1500);

        await rec.step("chon-ngay-trong");
        const free = page.getByLabel("Thứ muốn để trống");
        await free.selectOption("6");
        await expect(region.getByText(/Không trống được Thứ 6/).first()).toBeVisible();
        await region.getByText(/Không trống được Thứ 6/).first().scrollIntoViewIfNeeded();
        await rec.pause(2200);
        await free.selectOption("2");
        await expect(region.locator("li").first()).toContainText("Trống Thứ 2");
        await rec.pause(1000);

        await rec.step("xem-phuong-an");
        await region.locator("li").first().scrollIntoViewIfNeeded();
        await rec.point(region.locator("li").first());
        await rec.pause(2200);

        await rec.step("ap-dung");
        await page.getByRole("button", { name: "Áp dụng phương án 1" }).click();
        await expect(page.getByText("(đang chọn +14)")).toBeVisible();
        await rec.pause(2400);
      },
    );
  });

  test(`hang-cho-${device}`, async ({ browser }) => {
    await recordGuide(
      browser,
      {
        id: "hang-cho",
        device,
        baseURL: BASE,
        storageState: GUIDE_AUTH.student,
        startPath: "/sinh-vien/dang-ky-hoc-phan",
        ready: boardReady,
        restore: async (page) => {
          const leave = page.getByRole("button", { name: "Rời danh sách chờ lớp SE3006-01" });
          if (await leave.isVisible().catch(() => false)) await leave.click();
        },
      },
      async (rec) => {
        const { page } = rec;
        const join = page.getByRole("button", { name: "Vào danh sách chờ lớp SE3006-01" });
        await rec.step("lop-day");
        await join.scrollIntoViewIfNeeded();
        await rec.pause(400);
        await rec.point(join);
        await rec.pause(1800);

        await rec.step("vao-hang");
        await join.click();
        const row = page.locator("li").filter({ has: page.getByText("SE3006-01", { exact: true }) });
        await expect(row.getByText("Đang chờ · vị trí 1/1")).toBeVisible();
        await rec.point(row.getByText("Đang chờ · vị trí 1/1"));
        await rec.pause(2400);

        await rec.step("roi-hang");
        await page.getByRole("button", { name: "Rời danh sách chờ lớp SE3006-01" }).click();
        await expect(join).toBeVisible();
        await rec.pause(1600);
      },
    );
  });

  test(`thoi-khoa-bieu-${device}`, async ({ browser }) => {
    await recordGuide(
      browser,
      {
        id: "thoi-khoa-bieu",
        device,
        baseURL: BASE,
        storageState: GUIDE_AUTH.student,
        prepare: enrollFour,
        startPath: "/sinh-vien/thoi-khoa-bieu",
        ready: async (page) => waitForHydration(page.getByRole("button", { name: "In TKB" })),
        restore: cancelAllEnrollments,
      },
      async (rec) => {
        const { page } = rec;
        await rec.step("xem-tuan");
        if (mobile) {
          await page.mouse.wheel(0, 420);
          await rec.pause(1200);
          await page.mouse.wheel(0, 420);
        } else {
          await page.getByRole("table", { name: "Thời khóa biểu tuần" }).scrollIntoViewIfNeeded();
          await rec.point(page.getByRole("table", { name: "Thời khóa biểu tuần" }).getByText("SE3006").first());
        }
        await rec.pause(2200);

        await rec.step("danh-sach");
        const list = page.getByRole("heading", { name: "Danh sách lớp" });
        await list.scrollIntoViewIfNeeded();
        await rec.point(list);
        await rec.pause(2200);

        await rec.step("tai-ics");
        const ics = page.getByRole("link", { name: /Thêm vào lịch \(\.ics\)/ });
        await ics.scrollIntoViewIfNeeded();
        await rec.pause(500);
        const download = page.waitForEvent("download");
        await ics.click();
        expect((await download).suggestedFilename()).toMatch(/\.ics$/);
        await rec.pause(1500);
      },
    );
  });

  test(`ket-qua-lo-trinh-${device}`, async ({ browser }) => {
    await recordGuide(
      browser,
      {
        id: "ket-qua-lo-trinh",
        device,
        baseURL: BASE,
        storageState: GUIDE_AUTH.student,
        startPath: "/sinh-vien/ket-qua",
        ready: async (page) => {
          await expect(page.getByText("Điểm TB tích lũy (hệ 4)")).toBeVisible();
          await waitForHydration(page.getByRole("link", { name: mobile ? /CTĐT/ : "Chương trình đào tạo" }).filter({ visible: true }).first());
        },
      },
      async (rec) => {
        const { page } = rec;
        await rec.step("xem-diem");
        await rec.point(page.getByText("Điểm TB tích lũy (hệ 4)"));
        await rec.pause(1300);
        await page.mouse.wheel(0, mobile ? 520 : 360);
        await rec.pause(1500);

        await rec.step("ban-do");
        const nav = mobile
          ? page.getByRole("navigation", { name: "Điều hướng nhanh" }).getByRole("link", { name: /CTĐT/ })
          : page.getByRole("link", { name: "Chương trình đào tạo", exact: true }).filter({ visible: true }).first();
        await nav.click();
        await expect(page.getByText("Dự kiến tốt nghiệp HK2 2027–2028")).toBeVisible();
        await expect(page.getByText("SE3008 → SE4003 → SE4999")).toBeVisible();
        await rec.pause(2400);

        await rec.step("neu-tre");
        await page.getByRole("button", { name: /^SE3008 Đồ án chuyên ngành 1/ }).click();
        await rec.pause(900);
        await page.getByRole("button", { name: "Nếu học trễ 1 kỳ?" }).click();
        const verdict = page.getByText("Tốt nghiệp trễ 1 học kỳ (HK1 2028–2029).");
        await expect(verdict).toBeVisible();
        await verdict.scrollIntoViewIfNeeded();
        await rec.pause(2400);
      },
    );
  });
  test(`nop-nguyen-vong-${device}`, async ({ browser }) => {
    // Đợt nguyện vọng ĐANG MỞ cho khóa 2024 KTPM (testkit, tag "guide") — đợt trực tiếp trùng đối tượng tạm dời; hoàn tác ở restore
    testkit("preference-undo", "--tag", "guide");
    testkit("preference-demo", "--state", "open", "--tag", "guide");
    await recordGuide(
      browser,
      {
        id: "nop-nguyen-vong",
        device,
        baseURL: BASE,
        storageState: GUIDE_AUTH.student,
        startPath: "/sinh-vien/nguyen-vong",
        ready: async (page) => waitForHydration(page.getByRole("button", { name: "Thêm SE3005 vào nguyện vọng" })),
        restore: async () => {
          testkit("preference-undo", "--tag", "guide");
        },
      },
      async (rec) => {
        const { page } = rec;
        await rec.step("them");
        for (const code of ["SE3005", "SE3007", "SE3008"]) {
          await page.getByRole("button", { name: `Thêm ${code} vào nguyện vọng` }).click();
          await rec.pause(700);
        }
        await rec.pause(800);

        await rec.step("xep-thu-tu");
        const up = page.getByRole("button", { name: "Đưa SE3008 lên" });
        await up.click();
        await rec.pause(800);
        await up.click();
        await rec.pause(1200);

        await rec.step("chon-lop");
        await page.getByRole("checkbox", { name: /^SE3005-02/ }).check();
        await rec.pause(900);
        await page.getByRole("checkbox", { name: "Tránh buổi tối (tiết 13–16)" }).check();
        await rec.pause(1200);

        await rec.step("luu");
        await page.getByRole("button", { name: "Lưu nguyện vọng" }).click();
        const preview = page.getByRole("heading", { name: "Nếu bạn bốc thăm lượt đầu" });
        await expect(preview).toBeVisible();
        await preview.scrollIntoViewIfNeeded();
        await rec.pause(2200);

        await rec.step("tai-bien-nhan");
        const download = page.getByRole("button", { name: "Tải biên nhận (.json)" });
        await download.scrollIntoViewIfNeeded();
        await rec.pause(600);
        await download.click();
        await rec.pause(1800);
      },
    );
  });
}
