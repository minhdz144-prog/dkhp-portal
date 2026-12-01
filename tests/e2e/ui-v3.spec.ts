import { expect, test, type Page } from "@playwright/test";
import { AUTH, cancelAllEnrollments, shot, waitForHydration } from "./helpers";

/**
 * Giao diện v3 "App hiện đại" (Giai đoạn 7) — hành vi của KHUNG + CHUYỂN TRANG + ảnh chế độ tối.
 * Claude không có trình duyệt thật để thử tay → mọi hiệu ứng/bố cục được kiểm tự động ở đây (Edge).
 * Màu chữ đạt AA được canh ở tests/unit/design-tokens.test.ts.
 */

async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `trang ${page.url()} bị cuộn ngang`).toBeLessThanOrEqual(0);
}

// ─────────────────────────────── KHUNG ───────────────────────────────

test.describe("khung — mục menu đang xem (aria-current)", () => {
  const cases = [
    { role: "student", auth: AUTH.student, home: "/sinh-vien", homeLabel: "Tổng quan", next: "Đăng ký học phần", nextUrl: /\/sinh-vien\/dang-ky-hoc-phan$/ },
    { role: "lecturer", auth: AUTH.lecturer, home: "/giang-vien", homeLabel: "Tổng quan", next: "Lịch dạy", nextUrl: /\/giang-vien\/lich-day$/ },
    { role: "admin", auth: AUTH.admin, home: "/quan-tri", homeLabel: "Bảng điều khiển", next: "Học kỳ", nextUrl: /\/quan-tri\/hoc-ky$/ },
  ] as const;

  for (const c of cases) {
    test.describe(c.role, () => {
      test.use({ storageState: c.auth });
      test(`${c.home}: mục "${c.homeLabel}" → "${c.next}"`, async ({ page }) => {
        await page.goto(c.home);
        const menu = page.getByRole("navigation", { name: "Menu khu vực" });
        await expect(menu.getByRole("link", { name: c.homeLabel })).toHaveAttribute("aria-current", "page");
        await menu.getByRole("link", { name: c.next }).click();
        await expect(page).toHaveURL(c.nextUrl);
        await expect(menu.getByRole("link", { name: c.next })).toHaveAttribute("aria-current", "page");
        await expect(menu.getByRole("link", { name: c.homeLabel })).not.toHaveAttribute("aria-current", "page");
      });
    });
  }
});

test.describe("khung — sinh viên", () => {
  test.use({ storageState: AUTH.student });

  test("liên kết 'Bỏ qua đến nội dung chính' đưa bàn phím vào <main>", async ({ page }) => {
    await page.goto("/sinh-vien");
    // chờ NỘI DUNG trang (không phải skeleton — skeleton không có phần tử nhận focus → Tab nhảy ra ngoài <main>)
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Xin chào");
    await page.getByRole("link", { name: "Bỏ qua đến nội dung chính" }).focus();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    const inMain = await page.evaluate(() => !!document.activeElement?.closest("#noi-dung"));
    expect(inMain, "Tab sau khi bỏ qua phải tới phần tử trong nội dung chính").toBe(true);
  });

  // Next 16 + cacheComponents giữ trang cũ bằng <Activity> → Back khôi phục state. Hiệu ứng chuyển trang KHÔNG được phá điều này
  // (vì vậy không key theo pathname ở layout, không template.tsx — red team T7.02 #1).
  test("Back giữ lựa chọn lớp đang dở trên trang đăng ký, và Back/Forward KHÔNG có hiệu ứng", async ({ page }) => {
    await page.goto("/sinh-vien/dang-ky-hoc-phan");
    const pick = page.getByRole("button", { name: "Chọn lớp IT3201-03" });
    await waitForHydration(pick); // bấm trước khi hydrate = mất cú bấm (review T7.02)
    await pick.click(); // chỉ CHỌN, không gửi → không đổi dữ liệu
    await expect(page.getByText("(đang chọn +3)")).toBeVisible();
    await page.getByRole("navigation", { name: "Menu khu vực" }).getByRole("link", { name: "Thời khóa biểu" }).click();
    await expect(page).toHaveURL(/\/sinh-vien\/thoi-khoa-bieu$/);
    await expect(page.getByRole("heading", { level: 1, name: "Thời khóa biểu" })).toBeVisible();
    await probeViewTransitions(page);
    await page.goBack();
    await expect(page).toHaveURL(/\/sinh-vien\/dang-ky-hoc-phan$/);
    await expect(page.getByText("(đang chọn +3)")).toBeVisible();
    // v4 (Gđ 15, red team #9): <Activity> hiện lại trang cũ = chạy lại animation CSS → .stagger CHỈ ở trang tổng quan
    expect(await runningFx(page, "^v4-"), "Back chạy lại hiệu ứng hiện lần lượt").toEqual([]);
    await page.goForward();
    await expect(page).toHaveURL(/\/sinh-vien\/thoi-khoa-bieu$/);
    await expect(page.getByRole("heading", { level: 1, name: "Thời khóa biểu" })).toBeVisible();
    await page.waitForTimeout(400);
    const probe = await readProbe(page);
    expect(probe.anims.filter((a) => a.duration > 0), "Back/Forward không được có hiệu ứng").toEqual([]);
  });

  test("header khu vực hiện tên trang đang xem", async ({ page }) => {
    await page.goto("/sinh-vien/dang-ky-hoc-phan");
    await expect(page.getByRole("banner")).toContainText("Đăng ký học phần");
    await page.goto("/sinh-vien/thong-bao-ca-nhan"); // trang không có trong menu → tên khu vực
    await expect(page.getByRole("banner")).toContainText("Khu vực Sinh viên");
    await expect(page.getByRole("banner")).not.toContainText("Đăng ký học phần");
  });
});

test.describe("khung — không cuộn ngang (375px, 1024px và 1440px)", () => {
  const pages = [
    { auth: undefined, url: "/" },
    { auth: undefined, url: "/huong-dan" },
    { auth: AUTH.student, url: "/sinh-vien" },
    { auth: AUTH.lecturer, url: "/giang-vien" },
    { auth: AUTH.admin, url: "/quan-tri" },
  ];
  for (const p of pages) {
    test.describe(p.url, () => {
      if (p.auth) test.use({ storageState: p.auth });
      test(`${p.url} không tràn ngang`, async ({ page }) => {
        for (const width of [375, 1024, 1440]) {
          await page.setViewportSize({ width, height: 800 });
          await page.goto(p.url);
          await expect(page.locator("h1").first()).toBeVisible();
          await expectNoHorizontalScroll(page);
        }
      });
    });
  }
});

// ─────────────────────────── CHUYỂN TRANG ───────────────────────────

type VtProbe = { calls: number; anims: { pseudo: string; name: string; duration: number }[] };

/**
 * Bọc `document.startViewTransition` để đếm số lần React gọi và ghi lại các animation `::view-transition-*`
 * khi transition sẵn sàng. Dữ liệu nằm ở `window.__vt` (tồn tại suốt các lần điều hướng phía client).
 */
async function probeViewTransitions(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __vt: VtProbe };
    w.__vt = { calls: 0, anims: [] };
    if (typeof document.startViewTransition !== "function") return;
    const original = document.startViewTransition.bind(document);
    document.startViewTransition = (arg) => {
      w.__vt.calls++;
      const transition = original(arg);
      transition.ready
        .then(() => {
          for (const a of document.getAnimations()) {
            const effect = a.effect as KeyframeEffect | null;
            const pseudo = effect?.pseudoElement ?? "";
            if (!pseudo.startsWith("::view-transition")) continue;
            w.__vt.anims.push({ pseudo, name: (a as CSSAnimation).animationName ?? "", duration: Number(effect?.getComputedTiming().duration ?? 0) });
          }
        })
        .catch(() => {});
      return transition;
    };
  });
}

const readProbe = (page: Page) => page.evaluate(() => (window as unknown as { __vt: VtProbe }).__vt);

test.describe("chuyển trang mượt (ViewTransition)", () => {
  test.use({ storageState: AUTH.student });

  // Trang khu vực là ĐỘNG (đọc phiên) → Next hiện loading.tsx ngay lúc điều hướng, nội dung thật tới sau trong 1 transition
  // KHÔNG type → chỉ hiệu ứng RA (trang cũ mờ đi) chạy với type "nav" (đo bằng probe, Phiên 14). Nếu nội dung tới quá nhanh,
  // trình duyệt bỏ (skip) transition đầu → thử tối đa 3 lần điều hướng qua lại, cần ít nhất 1 lần thấy hiệu ứng.
  test("bấm mục menu → trang cũ rời đi bằng hiệu ứng ngắn (≤ 200 ms), không mờ cả khung", async ({ page }) => {
    await page.goto("/sinh-vien");
    const menu = page.getByRole("navigation", { name: "Menu khu vực" });
    await waitForHydration(menu.getByRole("link", { name: "Kết quả học tập" }));
    await probeViewTransitions(page);
    const hops = [
      ["Kết quả học tập", /\/sinh-vien\/ket-qua$/],
      ["Tổng quan", /\/sinh-vien$/],
      ["Kết quả học tập", /\/sinh-vien\/ket-qua$/],
    ] as const;
    for (const [label, url] of hops) {
      await menu.getByRole("link", { name: label }).click();
      await expect(page).toHaveURL(url);
      await expect(page.locator("h1").first()).toBeVisible();
      await page.waitForTimeout(400);
      if ((await readProbe(page)).anims.some((a) => a.name === "vt-fade-out")) break;
    }
    const probe = await readProbe(page);
    expect(probe.calls, "React phải gọi startViewTransition khi bấm link menu").toBeGreaterThanOrEqual(1);
    expect(probe.anims.some((a) => a.name === "vt-fade-out" && a.pseudo.startsWith("::view-transition-old(")), "không thấy hiệu ứng rời trang vt-fade-out").toBe(true);
    for (const a of probe.anims) expect(a.duration, `${a.pseudo} ${a.name}`).toBeLessThanOrEqual(200);
    // khung (header, sidebar) nằm trong ảnh "root" → không được mờ dần cả trang
    expect(await page.getByRole("banner").evaluate((el) => getComputedStyle(el).viewTransitionName), "header phải được ghim").toBe("app-header");
    expect(probe.anims.filter((a) => a.pseudo.includes("(root)") && a.duration > 0)).toEqual([]);
  });

  test("làm mới sĩ số định kỳ (router.refresh 30 s) KHÔNG tạo hiệu ứng", async ({ page }) => {
    await page.clock.install();
    await page.goto("/sinh-vien/dang-ky-hoc-phan");
    const pick = page.getByRole("button", { name: "Chọn lớp IT3201-03" });
    await waitForHydration(pick);
    await pick.click(); // chỉ CHỌN (không gửi) — sau khi làm mới lựa chọn phải còn nguyên
    await expect(page.getByText("(đang chọn +3)")).toBeVisible();
    await probeViewTransitions(page);
    // request làm mới = RSC nhưng KHÔNG phải prefetch link (review T7.02)
    const refresh = page.waitForRequest((req) => req.headers()["rsc"] === "1" && !req.headers()["next-router-prefetch"], { timeout: 15_000 });
    await page.clock.fastForward(31_000);
    await refresh; // đã thực sự làm mới
    await page.waitForTimeout(1_000);
    const probe = await readProbe(page);
    expect(probe.anims.filter((a) => a.duration > 0), "refresh không được có animation").toEqual([]);
    await expect(page.getByText("(đang chọn +3)")).toBeVisible();
  });

  test("giảm chuyển động (prefers-reduced-motion) → thời lượng 0", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/sinh-vien");
    const link = page.getByRole("navigation", { name: "Menu khu vực" }).getByRole("link", { name: "Chương trình đào tạo" });
    await waitForHydration(link);
    await probeViewTransitions(page);
    const menu = page.getByRole("navigation", { name: "Menu khu vực" });
    // như ca đầu: transition có thể bị bỏ (skip) khi nội dung tới quá nhanh → thử tối đa 3 lần
    const hops = [
      ["Chương trình đào tạo", /\/sinh-vien\/chuong-trinh$/],
      ["Tổng quan", /\/sinh-vien$/],
      ["Chương trình đào tạo", /\/sinh-vien\/chuong-trinh$/],
    ] as const;
    for (const [label, url] of hops) {
      await menu.getByRole("link", { name: label }).click();
      await expect(page).toHaveURL(url);
      await expect(page.locator("h1").first()).toBeVisible();
      await page.waitForTimeout(400);
      if ((await readProbe(page)).anims.some((a) => a.name === "vt-fade-out")) break;
    }
    const probe = await readProbe(page);
    expect(probe.anims.some((a) => a.name === "vt-fade-out"), "không bắt được hiệu ứng rời trang để kiểm").toBe(true);
    for (const a of probe.anims) expect(a.duration, `${a.pseudo} ${a.name}`).toBe(0);
  });
});

// ───────────────────────── ẢNH CHẾ ĐỘ TỐI ─────────────────────────

async function expectDark(page: Page) {
  // Bộ giao diện (T9.02) mặc định `system` → theo `colorScheme` của trình duyệt
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  await expect(page.locator("h1").first()).toBeVisible();
}

test.describe("chế độ tối — ảnh duyệt giao diện", () => {
  test.use({ colorScheme: "dark" });

  test("cổng công khai + đăng nhập", async ({ page }) => {
    await page.goto("/");
    await expectDark(page);
    await shot(page, "d01-toi-trang-chu");
    await page.goto("/dang-nhap");
    await expectDark(page);
    await shot(page, "d00-toi-dang-nhap");
  });

  test.describe("sinh viên", () => {
    test.use({ storageState: AUTH.student });
    test("tổng quan + đăng ký + thời khóa biểu", async ({ page }) => {
      await page.goto("/sinh-vien");
      await expectDark(page);
      await shot(page, "d10-toi-sv-tong-quan");
      await page.goto("/sinh-vien/dang-ky-hoc-phan");
      await expectDark(page);
      await expect(page.getByRole("button", { name: /^Chọn lớp / }).first()).toBeVisible();
      await shot(page, "d11-toi-sv-dang-ky");
      await page.goto("/sinh-vien/thoi-khoa-bieu");
      await expectDark(page);
      await shot(page, "d12-toi-sv-tkb");
    });
  });

  test.describe("phòng đào tạo", () => {
    test.use({ storageState: AUTH.admin });
    test("bảng điều khiển", async ({ page }) => {
      await page.goto("/quan-tri");
      await expectDark(page);
      await shot(page, "d30-toi-pdt-bang-dieu-khien");
    });
  });
});

// ─────────────────── ĐĂNG KÝ HỌC PHẦN CHIA ĐÔI (T7.03) ───────────────────

test.describe("đăng ký học phần v3 (1440×900)", () => {
  test.use({ storageState: AUTH.student });

  test("đúng 1 nút chính; nút Đăng ký luôn trong khung nhìn khi cuộn danh sách", async ({ page }) => {
    await page.goto("/sinh-vien/dang-ky-hoc-phan");
    const pick = page.getByRole("button", { name: "Chọn lớp SE3007-02" });
    await waitForHydration(pick);
    // Button chính = data-slot button + data-variant default (Badge/TabsList cũng có data-variant → phải kèm data-slot)
    const primary = page.locator('main [data-slot="button"][data-variant="default"]').filter({ visible: true });
    await expect(primary).toHaveCount(1);
    await pick.click(); // chỉ CHỌN, không gửi
    await expect(primary).toHaveCount(1);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight / 2));
    await expect(page.getByRole("button", { name: "Đăng ký 1 lớp" })).toBeInViewport();
    await expect(page.getByRole("complementary", { name: "Thời khóa biểu xem trước" })).toContainText("SE3007");
  });

  test("đăng ký xong: kết quả + ô 'Vừa đăng ký' (giảm chuyển động → không hiệu ứng), rồi hủy", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/sinh-vien/dang-ky-hoc-phan");
    const pick = page.getByRole("button", { name: "Chọn lớp SE3007-02" });
    await waitForHydration(pick);
    await pick.click();
    await page.getByRole("button", { name: "Đăng ký 1 lớp" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Gửi đăng ký" }).click();
    try {
      await expect(page.getByRole("region", { name: "Kết quả đăng ký" })).toContainText("SE3007-02");
      const badge = page.getByRole("complementary", { name: "Thời khóa biểu xem trước" }).getByText("Vừa đăng ký").filter({ visible: true }).first();
      await expect(badge).toBeVisible();
      const duration = await badge.evaluate((el) => getComputedStyle(el.closest("[data-highlight]") ?? el).animationDuration);
      expect(parseFloat(duration) * (duration.endsWith("ms") ? 1 : 1000), `animation-duration = ${duration}`).toBeLessThanOrEqual(0.02); // quy tắc reduced-motion toàn cục: 0.01ms
      await shot(page, "14b-sv-vua-dang-ky");
      // chọn lớp khác → nhãn "Vừa đăng ký" biến mất (chỉ phản hồi cho lần gửi gần nhất)
      await page.getByRole("button", { name: "Chọn lớp IT3201-03" }).click();
      await expect(page.getByRole("complementary", { name: "Thời khóa biểu xem trước" })).not.toContainText("Vừa đăng ký");
    } finally {
      await cancelAllEnrollments(page); // hoàn tác
    }
  });
});

// ─────────────────── TỔNG QUAN SV (BENTO) + TKB (T7.04) ───────────────────

test.describe("tổng quan sinh viên v3", () => {
  test.use({ storageState: AUTH.student });

  // Gđ 16 (T16.06 — A3, CÓ CHỦ ĐÍCH): "Học phí" từng xuất hiện 2 lần (ô số liệu dải chào + thẻ "Học phí") → giữ ô dải chào,
  // thẻ thứ 4 đổi thành "Thông báo mới" (thông tin chưa có ở đâu khác trên Tổng quan)
  test("ô bento: lịch đăng ký của trường (việc gấp) · hôm nay · thông báo mới · lộ trình; 'Học phí' chỉ ở dải chào", async ({ page }) => {
    await page.goto("/sinh-vien");
    const main = page.getByRole("main");
    for (const name of [/Lịch đăng ký của trường/, /Hôm nay/, /Thông báo mới/, /Lộ trình của bạn/]) {
      await expect(main.getByRole("heading", { name })).toBeVisible();
    }
    await expect(main.getByRole("heading", { name: /Học phí/ })).toHaveCount(0);
    // v4 (30/11): "Học kỳ này" + tín chỉ tích lũy + học phí thành 3 ô số liệu trong dải chào (h1 duy nhất)
    const hero = main.getByRole("region", { name: /Xin chào/ });
    for (const label of ["Tín chỉ tích lũy", "Học kỳ này", "Học phí"]) {
      await expect(hero.getByRole("term").filter({ hasText: label })).toBeVisible();
    }
    // đợt seed mở đến 31/12/2026, áp dụng mọi khóa → có nút PHỤ dẫn sang trang đăng ký (trang đó mới nói chính xác được đăng ký hay không)
    await expect(main.getByRole("link", { name: "Mở trang đăng ký" })).toBeVisible();
    await expect(main.getByText(/Dự kiến tốt nghiệp/).filter({ visible: true })).toHaveCount(1);
    await expect(main.getByText("Lối tắt")).toHaveCount(0);
    await shot(page, "10b-sv-tong-quan");
  });
});

test.describe("lịch dạy giảng viên — cột hôm nay", () => {
  test.use({ storageState: AUTH.lecturer });

  test("đúng 1 cột hôm nay (aria-current=date) hiển thị", async ({ page }) => {
    await page.goto("/giang-vien/lich-day");
    await expect(page.getByRole("table", { name: "Thời khóa biểu tuần" })).toBeVisible();
    const isSunday = await page.evaluate(() => new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "Asia/Ho_Chi_Minh" }).format(new Date()) === "Sun");
    const sundayColumn = await page.getByRole("columnheader", { name: /Chủ nhật/ }).count();
    test.skip(isSunday && sundayColumn === 0, "Hôm nay là Chủ nhật và GV không có buổi CN → lưới không vẽ cột CN");
    await expect(page.locator('[role="columnheader"][aria-current="date"]').filter({ visible: true })).toHaveCount(1);
  });
});

// ─────────────── TRANG CHỦ · BẢNG ĐIỀU KHIỂN PĐT · ĐĂNG NHẬP (T7.05) ───────────────

test.describe("trang chủ v3 (1440×900)", () => {
  // Gđ 16 (T16.02, CÓ CHỦ ĐÍCH): khối chip "Theo chuyên mục" ở trang chủ đã BỎ (tin lặp 3 lần — góp ý GVHD 01/12);
  // đường vào chuyên mục giờ ở /thong-bao (public.spec bấm "Học phí" sau "Xem thông báo") → bỏ bước bấm chip ở đây.
  test("lịch đăng ký (việc gấp) trên mép gấp; 1 nút chính; liên kết Xem thông báo", async ({ page }) => {
    await page.goto("/");
    const card = page.getByRole("region", { name: /Lịch đăng ký học phần/ });
    await expect(card.getByText("Đóng đăng ký")).toBeVisible(); // nội dung thật (không phải skeleton) rồi mới đo
    const box = await card.boundingBox();
    expect(box!.y + box!.height, "thẻ lịch đăng ký phải nằm trên mép gấp 900px").toBeLessThanOrEqual(900);
    await expect(page.locator('main [data-slot="button"][data-variant="default"]').filter({ visible: true })).toHaveCount(1);
    await page.getByRole("link", { name: "Xem thông báo" }).click();
    await expect(page).toHaveURL(/\/thong-bao$/);
  });
});

test.describe("bảng điều khiển PĐT v3", () => {
  test.use({ storageState: AUTH.admin });
  test("4 ô KPI; nhãn 'Khóa 20xx' của biểu đồ không xuống dòng; không còn 'Lối tắt'", async ({ page }) => {
    await page.goto("/quan-tri");
    const main = page.getByRole("main");
    for (const label of ["Lượt đăng ký", "Lấp đầy chỗ", "TB tín chỉ / SV", "Danh sách chờ"]) {
      // khoanh vào hàng KPI (<dl>): bảng theo khóa có tiêu đề cột ẩn cùng chữ "Lượt đăng ký"
      await expect(main.locator("dl").getByText(label, { exact: true })).toBeVisible();
    }
    const labels = main.getByRole("rowheader", { name: /^Khóa \d{4}$/ });
    expect(await labels.count()).toBeGreaterThan(0);
    for (const th of await labels.all()) {
      const [h, lh] = await th.evaluate((el) => [el.getBoundingClientRect().height, parseFloat(getComputedStyle(el).lineHeight)]);
      expect(h, "nhãn khóa bị xuống dòng").toBeLessThan(1.5 * lh);
    }
    await expect(main.getByText("Lối tắt")).toHaveCount(0);
    await expect(page.locator('main [data-slot="button"][data-variant="default"]').filter({ visible: true })).toHaveCount(0);
  });
});

test.describe("đăng nhập khi trình duyệt TẮT JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  test("form vẫn gửi được (Server Action), sai mật khẩu → báo lỗi", async ({ page }) => {
    await page.goto("/dang-nhap");
    await page.getByLabel("Mã sinh viên / Mã giảng viên").fill("2451010099");
    await page.getByLabel("Mật khẩu", { exact: true }).fill("sai-mat-khau");
    await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
    await expect(page.getByRole("alert").filter({ hasText: /chưa đúng|tạm khóa|quá nhiều lần/ })).toBeVisible();
  });
});

// ─────────────────── V4 CHUNG (Gđ 15, T15.01 — red team #2 · #4 · #9) ───────────────────

/** Tên các animation CSS họ `fx-*`/`v4-*` đang chạy (kể cả đang chờ độ trễ — playState "running"). Bỏ qua skeleton/toast. */
async function runningFx(page: Page, family = "^(fx-|v4-)") {
  return page.evaluate(
    (src) =>
      document
        .getAnimations()
        .filter((a) => a.playState === "running" && new RegExp(src).test((a as CSSAnimation).animationName ?? ""))
        .map((a) => (a as CSSAnimation).animationName),
    family,
  );
}

/** Tỉ lệ tương phản WCAG giữa 2 màu `rgb(…)` đã tính (trình duyệt trả). */
function rgbContrast(a: string, b: string) {
  const lum = (c: string) => {
    const [r, g, bl] = (c.match(/[\d.]+/g) ?? []).slice(0, 3).map((v) => {
      const s = Number(v) / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Màu chỉ báo focus đang VẼ của phần tử đang focus: outline (nếu có) + các màu đặc trong box-shadow (vòng `ring-*`). */
async function focusIndicatorColors(page: Page) {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement;
    const cs = getComputedStyle(el);
    const colors: string[] = [];
    if (cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0) colors.push(cs.outlineColor);
    for (const c of cs.boxShadow.match(/rgba?\([^)]+\)/g) ?? []) {
      const alpha = Number(c.match(/rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)/)?.[1] ?? 1);
      if (alpha >= 0.9) colors.push(c);
    }
    return colors;
  });
}

test.describe("v4 chung — dải chào, vùng tối, hiệu ứng hữu hạn", () => {
  test.use({ storageState: AUTH.student });

  test("tổng quan SV: đúng 1 <h1>, nằm trong vùng dải chào", async ({ page }) => {
    await page.goto("/sinh-vien");
    const hero = page.getByRole("main").getByRole("region", { name: /Xin chào/ });
    await expect(hero.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(page.locator("h1")).toHaveCount(1);
  });

  test("sidebar tối (1440px): vòng focus của mục menu ≥ 3:1 so với nền sidebar", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/sinh-vien");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Xin chào");
    const nav = page.getByRole("navigation", { name: "Menu khu vực" });
    // mục KHÔNG đang xem: mục đang xem có quầng sáng teal (box-shadow) — đo nhầm nó thành vòng focus (đột biến bỏ vòng focus từng lọt)
    const onPlainItem = () => nav.evaluate((n) => n.contains(document.activeElement) && !document.activeElement?.hasAttribute("aria-current"));
    for (let i = 0; i < 14 && !(await onPlainItem()); i++) await page.keyboard.press("Tab");
    expect(await onPlainItem(), "Tab không tới được mục menu sidebar (không phải mục đang xem)").toBe(true);
    const bg = await page.locator("aside").first().evaluate((el) => getComputedStyle(el).backgroundColor);
    const colors = await focusIndicatorColors(page);
    expect(colors.length, "mục menu đang focus không có chỉ báo focus").toBeGreaterThan(0);
    expect(Math.max(...colors.map((c) => rgbContrast(c, bg))), `focus ${colors.join(" | ")} trên ${bg}`).toBeGreaterThanOrEqual(3);
  });

  test("Sheet menu điện thoại (nền tối): tiêu đề, mô tả, nút Đóng, vòng focus đọc được", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto("/sinh-vien");
    const open = page.getByRole("button", { name: "Mở menu" });
    await waitForHydration(open);
    await open.click();
    const sheet = page.getByRole("dialog");
    await expect(sheet.getByRole("navigation", { name: "Menu khu vực (di động)" })).toBeVisible();
    const bg = await sheet.evaluate((el) => getComputedStyle(el).backgroundColor);
    const color = (loc: ReturnType<typeof sheet.getByText>) => loc.evaluate((el) => getComputedStyle(el).color);
    for (const [what, loc] of [
      ["tiêu đề", sheet.getByText("Ntt.site", { exact: true })],
      ["mô tả", sheet.getByText("Khu vực Sinh viên")],
      ["mục menu", sheet.getByRole("link", { name: "Thời khóa biểu" })],
    ] as const) {
      expect(rgbContrast(await color(loc), bg), `${what} trên nền Sheet ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
    const close = sheet.getByRole("button", { name: "Đóng" });
    expect(rgbContrast(await close.evaluate((el) => getComputedStyle(el).color), bg), "biểu tượng nút Đóng").toBeGreaterThanOrEqual(3);
    await close.focus();
    await page.keyboard.press("Shift+Tab"); // về mục menu cuối bằng BÀN PHÍM → :focus-visible
    expect(await sheet.getByRole("navigation").evaluate((n) => n.contains(document.activeElement)), "Shift+Tab phải về mục menu").toBe(true);
    const colors = await focusIndicatorColors(page);
    expect(colors.length).toBeGreaterThan(0);
    expect(Math.max(...colors.map((c) => rgbContrast(c, bg))), `focus ${colors.join(" | ")} trên ${bg}`).toBeGreaterThanOrEqual(3);
  });

  test("giảm chuyển động: không độ trễ, không hiệu ứng fx/v4 nào chạy, khối .stagger hiện đủ ngay", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/sinh-vien");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Xin chào");
    const blocks = page.locator(".stagger > *");
    expect(await blocks.count()).toBeGreaterThan(1);
    for (const delay of await blocks.evaluateAll((els) => els.map((el) => getComputedStyle(el).animationDelay))) {
      expect(delay, "animation-delay khi giảm chuyển động").toBe("0s");
    }
    await page.waitForTimeout(300);
    expect(await runningFx(page)).toEqual([]);
    for (const o of await blocks.evaluateAll((els) => els.map((el) => getComputedStyle(el).opacity))) expect(o).toBe("1");
    await expect(page.locator(".fx-ping").filter({ visible: true })).toHaveCount(0);
  });

  test("không giảm chuyển động: mọi hiệu ứng fx/v4 TỰ DỪNG (hữu hạn ≤ 5 s — WCAG 2.2.2)", async ({ page }) => {
    await page.goto("/sinh-vien");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Xin chào");
    await expect.poll(() => runningFx(page), { timeout: 9_000, intervals: [500] }).toEqual([]);
  });
});
