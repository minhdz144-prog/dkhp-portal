import { expect, test, type Locator, type Page } from "@playwright/test";
import { HERO_INTERVAL_MS, HERO_SLIDES } from "@/lib/home-hero";
import { shot, waitForHydration } from "./helpers";

/**
 * KHỐI ĐẦU TRANG CHỦ — slide 5 ảnh (Minh chọn 24/11, kiểu EduTalk; ảnh từ ntt.edu.vn).
 * Canh: HTML máy chủ có sẵn slide 1 (tắt JS vẫn đọc được) · tự chuyển dừng được (WCAG 2.2.2) · rê chuột / focus bàn
 * phím / tab ẩn / giảm chuyển động thì không tự chuyển · đổi slide không xô nội dung bên dưới · chữ KHÔNG BAO GIỜ nằm
 * trên phần ảnh đã hiện rõ (ảnh ở nửa phải, mờ dần trước vùng chữ) · chỉ tải ảnh slide đang xem + slide kế.
 * Đồng hồ giả (`clock.install` trước `goto`, tua bằng `runFor`) → không phải chờ 6 giây thật.
 */

const hero = (page: Page) => page.getByRole("region", { name: "Giới thiệu Ntt.site", exact: true });
const title = (page: Page) => page.getByRole("heading", { level: 1 });
const dots = (h: Locator) => h.getByRole("button", { name: /^Mục \d+:/ });
const pauseButton = (h: Locator) => h.getByRole("button", { name: "Tạm dừng tự chuyển" });
const playButton = (h: Locator) => h.getByRole("button", { name: "Tiếp tục tự chuyển" });
const nextButton = (h: Locator) => h.getByRole("button", { name: "Mục sau" });
const prevButton = (h: Locator) => h.getByRole("button", { name: "Mục trước" });
const cta = (h: Locator, i: number) => h.getByRole("link", { name: HERO_SLIDES[i].cta.label, exact: true });
const tick = (page: Page, intervals = 1) => page.clock.runFor(HERO_INTERVAL_MS * intervals + 200);
/** Chuột ra khỏi dải slide (rê chuột lên dải = tạm dừng) — góc trái trên là header. */
const mouseAway = (page: Page) => page.mouse.move(4, 4);

async function open(page: Page) {
  await page.clock.install();
  await page.goto("/");
  const h = hero(page);
  await waitForHydration(dots(h).first()); // chấm hiện ở MỌI khổ (Mục trước/sau ẩn trên điện thoại → getByRole không thấy)
  await mouseAway(page);
  return h;
}

async function expectSlide(page: Page, h: Locator, i: number) {
  await expect(title(page)).toHaveText(HERO_SLIDES[i].title);
  await expect(h.getByRole("group", { name: `Mục ${i + 1} trên ${HERO_SLIDES.length}` })).toBeVisible();
  await expect(dots(h).nth(i)).toHaveAttribute("aria-current", "true");
  await expect(cta(h, i)).toHaveAttribute("href", HERO_SLIDES[i].cta.href);
}

/**
 * Tương phản chữ / nền THẬT của 1 phần tử (màu tính toán của trình duyệt; nền = nền đặc gần nhất đi ngược lên cha).
 * Lần đầu chạy: nút của slide (biến thể `outline`) kế thừa chữ TRẮNG của dải → trắng trên trắng — test dữ liệu không bắt được.
 */
const contrastOf = (l: Locator) =>
  l.evaluate((el) => {
    const rgb = (c: string) => {
      const m = c.match(/^rgba?\(([\d.]+), ([\d.]+), ([\d.]+)(?:, ([\d.]+))?\)$/);
      if (!m) throw new Error(`màu không đọc được: ${c}`);
      return { v: [m[1], m[2], m[3]].map(Number), a: m[4] === undefined ? 1 : Number(m[4]) };
    };
    const lum = ([r, g, b]: number[]) =>
      [r, g, b].map((x) => ((x /= 255) <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)).reduce((s, x, i) => s + x * [0.2126, 0.7152, 0.0722][i], 0);
    let node: Element | null = el;
    let bg: number[] | null = null;
    while (node && !bg) {
      const c = rgb(getComputedStyle(node).backgroundColor);
      if (c.a === 1) bg = c.v;
      node = node.parentElement;
    }
    const [hi, lo] = [lum(rgb(getComputedStyle(el).color).v), lum(bg ?? [255, 255, 255])].sort((a, b) => b - a);
    return (hi + 0.05) / (lo + 0.05);
  });

/** Mép phải THẬT của chữ (không phải hộp khối — h1/p rộng hết cột). */
const textRight = (l: Locator) =>
  l.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return Math.max(...[...range.getClientRects()].map((r) => r.right));
  });

test.describe("Trang chủ — slide đầu trang (1440×900)", () => {
  test("slide 1 có sẵn: 1 H1, câu phụ, nút phụ; 5 chấm; vẫn đúng 1 nút chính; thẻ lịch đăng ký trên mép gấp", async ({ page }) => {
    const h = await open(page);
    await expectSlide(page, h, 0);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(h).toContainText(HERO_SLIDES[0].text);
    await expect(dots(h)).toHaveCount(HERO_SLIDES.length);
    await expect(h).toHaveAttribute("aria-roledescription", "carousel");
    await expect(page.locator('main [data-slot="button"][data-variant="default"]').filter({ visible: true })).toHaveCount(1);
    for (const el of [title(page), h.locator("[data-hero-text] p").first(), cta(h, 0)]) {
      expect(await contrastOf(el), "chữ trong dải slide ≥ 4.5:1").toBeGreaterThanOrEqual(4.5);
    }

    const card = page.getByRole("region", { name: /Lịch đăng ký học phần/ });
    await expect(card.getByText("Đóng đăng ký")).toBeVisible();
    const box = await card.boundingBox();
    expect(box!.y + box!.height, "thẻ lịch đăng ký phải nằm trên mép gấp 900px").toBeLessThanOrEqual(900);
    await shot(page, "50-trang-chu-slide", { fullPage: false });
  });

  test("tự chuyển mỗi khoảng, hết vòng quay về slide 1; trong lúc tự chuyển vùng chữ KHÔNG đọc to (aria-live off)", async ({ page }) => {
    const h = await open(page);
    await expect(h.locator("[aria-live]")).toHaveAttribute("aria-live", "off");
    for (let i = 1; i <= HERO_SLIDES.length; i++) {
      await tick(page);
      await expectSlide(page, h, i % HERO_SLIDES.length);
    }
  });

  test("Tạm dừng → đứng yên; Tiếp tục → chạy lại (WCAG 2.2.2)", async ({ page }) => {
    const h = await open(page);
    await pauseButton(h).click();
    await mouseAway(page);
    await tick(page, 3);
    await expectSlide(page, h, 0);
    await expect(h.locator("[aria-live]")).toHaveAttribute("aria-live", "polite");

    await playButton(h).click();
    await mouseAway(page);
    await tick(page);
    await expectSlide(page, h, 1);
    await expect(pauseButton(h)).toBeVisible();
  });

  test("rê chuột lên dải slide → tạm dừng; rời chuột → chạy tiếp", async ({ page }) => {
    const h = await open(page);
    await h.hover();
    await tick(page, 3);
    await expectSlide(page, h, 0);
    await mouseAway(page);
    await tick(page);
    await expectSlide(page, h, 1);
  });

  test("thanh tiến trình ở chấm đang xem: chạy dần khi tự chuyển; rê chuột → đứng; Tạm dừng → thanh đầy, đứng yên", async ({ page }) => {
    // Minh 30/11: "cứ mấy giây là thanh ở dưới chạy xong rồi chuyển hình"
    const h = await open(page);
    const bar = dots(h).nth(0).locator("[data-hero-progress]");
    const anim = () => bar.evaluate((el) => `${getComputedStyle(el).animationName}|${getComputedStyle(el).animationPlayState}`);
    await expect.poll(anim).toBe("hero-progress|running");
    await expect(dots(h).nth(1).locator("[data-hero-progress]")).toHaveCount(0); // chỉ chấm đang xem có thanh
    await h.hover();
    await expect.poll(anim).toBe("hero-progress|paused");
    await mouseAway(page);
    await expect.poll(anim).toBe("hero-progress|running");
    await pauseButton(h).click();
    await mouseAway(page);
    await expect(bar).toHaveCount(0); // dừng hẳn → vạch đầy đứng yên, không còn thanh chạy
    await expect(dots(h).nth(0)).toHaveAttribute("aria-current", "true");
  });

  test("rê chuột GIỮA CHỪNG rồi rời → chạy NỐT phần còn lại (không đếm lại từ đầu)", async ({ page }) => {
    const h = await open(page);
    await page.clock.runFor(HERO_INTERVAL_MS / 2);
    await h.hover();
    await tick(page, 3);
    await expectSlide(page, h, 0);
    await mouseAway(page);
    await page.clock.runFor(HERO_INTERVAL_MS / 2 + 300);
    // chờ NGẮN: đồng hồ giả vẫn trôi theo giờ thật → chờ mặc định 5 s thì code đếm lại từ đầu cũng kịp đủ 6 s
    await expect(title(page)).toHaveText(HERO_SLIDES[1].title, { timeout: 1000 });
  });

  test("bấm Mục trước / chấm / Mục sau → đổi đúng slide, nút đổi theo; đã tự chọn thì THÔI tự chuyển", async ({ page }) => {
    const h = await open(page);
    await prevButton(h).click();
    await expectSlide(page, h, HERO_SLIDES.length - 1); // quay vòng
    await dots(h).nth(2).click();
    await expectSlide(page, h, 2);
    await nextButton(h).click();
    await expectSlide(page, h, 3);
    await mouseAway(page);
    await tick(page, 3);
    await expectSlide(page, h, 3);
    await expect(playButton(h)).toBeVisible();
  });

  test("focus bằng BÀN PHÍM vào dải slide → thôi tự chuyển; Enter ở Mục sau thì sang slide kế", async ({ page }) => {
    const h = await open(page);
    // vào nút của slide bằng phím Tab (Shift+Tab rồi Tab → :focus-visible như người dùng bàn phím thật)
    await cta(h, 0).focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await expect(cta(h, 0)).toBeFocused();
    await tick(page, 3);
    await expectSlide(page, h, 0);
    await expect(playButton(h)).toBeVisible();

    await nextButton(h).focus();
    await page.keyboard.press("Enter");
    await expectSlide(page, h, 1);
  });

  test("tab bị ẩn (chuyển tab khác) → không tự chuyển; hiện lại → chạy tiếp", async ({ page }) => {
    const h = await open(page);
    const setHidden = (hidden: boolean) =>
      page.evaluate((v) => {
        Object.defineProperty(document, "hidden", { configurable: true, get: () => v });
        Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (v ? "hidden" : "visible") });
        document.dispatchEvent(new Event("visibilitychange"));
      }, hidden);
    await setHidden(true);
    await tick(page, 3);
    await expectSlide(page, h, 0);
    await setHidden(false);
    await tick(page);
    await expectSlide(page, h, 1);
  });

  test("chỉ tải ảnh slide đang xem + slide kế (không tải cả 5 ảnh ngay); ảnh đầu ưu tiên cao", async ({ page }) => {
    const h = await open(page);
    const imgs = h.locator("img");
    await expect(imgs).toHaveCount(2);
    await expect(imgs.first()).toHaveAttribute("fetchpriority", "high");
    await expect(imgs.first()).toHaveAttribute("alt", "");
    await nextButton(h).click();
    await expect(imgs).toHaveCount(3);
    await expect.poll(() => imgs.nth(1).evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
  });

  test("đổi slide KHÔNG làm đổi chiều cao dải (không xô nội dung bên dưới)", async ({ page }) => {
    const h = await open(page);
    const heights: number[] = [];
    for (let i = 0; i < HERO_SLIDES.length; i++) {
      await dots(h).nth(i).click();
      await expectSlide(page, h, i);
      heights.push(Math.round((await h.boundingBox())!.height));
    }
    expect(new Set(heights).size, `chiều cao: ${heights.join(", ")}`).toBe(1);
  });

  test("chữ không bao giờ nằm trên phần ảnh đã hiện rõ — ở 1024 / 1280 / 1440 / 1920px", async ({ page }) => {
    const h = await open(page);
    for (const width of [1024, 1280, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      for (let i = 0; i < HERO_SLIDES.length; i++) {
        await dots(h).nth(i).click();
        await expectSlide(page, h, i);
        const photo = h.locator("[data-hero-photo]");
        const box = (await photo.boundingBox())!;
        const fade = await photo.evaluate((el) => parseFloat(getComputedStyle(el).getPropertyValue("--hero-fade-start")) / 100);
        expect(fade, "thiếu --hero-fade-start").toBeGreaterThan(0);
        const limit = box.x + fade * box.width;
        const text = h.locator("[data-hero-text]");
        for (const el of [title(page), text.locator("p").first(), cta(h, i)]) {
          expect(await textRight(el), `${width}px · slide ${i + 1}`).toBeLessThanOrEqual(limit + 1);
        }
        const controls = (await h.locator("[data-hero-controls]").boundingBox())!;
        expect(controls.x + controls.width, `${width}px · nút điều khiển`).toBeLessThanOrEqual(limit + 1);
      }
    }
  });
});

test.describe("Trang chủ — slide trên điện thoại (375×812)", () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test("ảnh trên, chữ dưới; không cuộn ngang; đổi slide không đổi chiều cao; thẻ lịch đăng ký ngay sau dải", async ({ page }) => {
    const h = await open(page);
    const photo = (await h.locator("[data-hero-photo]").boundingBox())!;
    const heading = (await title(page).boundingBox())!;
    expect(photo.y + photo.height, "ảnh nằm trên chữ").toBeLessThanOrEqual(heading.y + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

    const heights: number[] = [];
    for (let i = 0; i < HERO_SLIDES.length; i++) {
      await dots(h).nth(i).click();
      await expectSlide(page, h, i);
      heights.push(Math.round((await h.boundingBox())!.height));
    }
    expect(new Set(heights).size, `chiều cao: ${heights.join(", ")}`).toBe(1);

    for (const b of await h.getByRole("button").all()) {
      const box = (await b.boundingBox())!;
      expect(box.height, "vùng chạm ≥ 44px").toBeGreaterThanOrEqual(44);
      expect(box.width, "vùng chạm ≥ 44px").toBeGreaterThanOrEqual(44);
    }
    await expect(page.getByRole("region", { name: /Lịch đăng ký học phần/ }).getByText("Đóng đăng ký")).toBeVisible();
    await shot(page, "51-trang-chu-slide-dien-thoai", { fullPage: false });
  });
});

test.describe("Trang chủ — slide ở chế độ tối", () => {
  test.use({ colorScheme: "dark" });

  test("chữ, câu phụ, nút của slide vẫn ≥ 4.5:1", async ({ page }) => {
    const h = await open(page);
    await expect(page.locator("html")).toHaveClass(/dark/);
    for (const el of [title(page), h.locator("[data-hero-text] p").first(), cta(h, 0)]) {
      expect(await contrastOf(el)).toBeGreaterThanOrEqual(4.5);
    }
    await shot(page, "d50-toi-trang-chu-slide", { fullPage: false });
  });
});

test.describe("Trang chủ — slide khi giảm chuyển động", () => {
  test.use({ reducedMotion: "reduce" });

  test("không tự chuyển, không có nút Tạm dừng; vẫn bấm Mục sau được", async ({ page }) => {
    const h = await open(page);
    await tick(page, 3);
    await expectSlide(page, h, 0);
    await expect(pauseButton(h)).toHaveCount(0);
    await expect(playButton(h)).toHaveCount(0);
    await nextButton(h).click();
    await expectSlide(page, h, 1);
  });
});

test.describe("Trang chủ — slide khi tắt JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("HTML máy chủ có slide 1 đầy đủ + đúng 1 ảnh đã tải; nút điều khiển (cần JS) không hiện", async ({ page }) => {
    await page.goto("/");
    const h = hero(page);
    await expect(title(page)).toHaveText(HERO_SLIDES[0].title);
    await expect(h).toContainText(HERO_SLIDES[0].text);
    await expect(cta(h, 0)).toHaveAttribute("href", HERO_SLIDES[0].cta.href);
    const imgs = h.locator("img");
    await expect(imgs).toHaveCount(1);
    await expect.poll(() => imgs.first().evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
    await expect(nextButton(h)).toHaveCount(0);
    await expect(dots(h)).toHaveCount(0);
  });
});
