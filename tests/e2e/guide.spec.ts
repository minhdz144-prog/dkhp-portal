import fs from "node:fs";
import path from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { GUIDES } from "@/lib/guide";
import { mediaSrc } from "@/lib/guide/player";
import { AUTH, shot, waitForHydration } from "./helpers";

/**
 * HƯỚNG DẪN SỬ DỤNG (Giai đoạn 8, T8.02) — trang công khai `/huong-dan` + trình phát `GuidePlayer`.
 * Mốc bước lấy từ CHÍNH `timeline.json` (bộ quay sinh) → quay lại video thì ca vẫn đúng.
 * Claude không có trình duyệt thật để thử tay → hành vi phát/tua/dừng được kiểm tự động ở đây (Edge).
 */

const guide = (id: string) => {
  const g = GUIDES.find((x) => x.id === id);
  if (!g?.media.may) throw new Error(`thiếu video ${id}`);
  return { ...g, may: g.media.may, dt: g.media.dt };
};

const region = (page: Page, name: string) => page.getByRole("region", { name, exact: true });

/** Ghi lại mọi lần `seeked` của thẻ video (mốc thật sau khi tua, không phụ thuộc video chạy tiếp bao xa). */
async function trackSeeked(video: Locator) {
  await video.evaluate((v) => {
    const el = v as HTMLVideoElement & { __seeked?: number[] };
    if (el.__seeked) return;
    el.__seeked = [];
    el.addEventListener("seeked", () => el.__seeked!.push(el.currentTime));
  });
}
const lastSeeked = (video: Locator) => video.evaluate((v) => (v as HTMLVideoElement & { __seeked?: number[] }).__seeked?.at(-1) ?? null);
const isPaused = (video: Locator) => video.evaluate((v) => (v as HTMLVideoElement).paused);
const currentTime = (video: Locator) => video.evaluate((v) => (v as HTMLVideoElement).currentTime);

/** Bấm bước i (0-based) của chức năng → video tua đúng mốc (cho phép +0,6 s: video phát tiếp sau khi tua). */
async function expectSeekTo(video: Locator, t: number) {
  await expect.poll(() => lastSeeked(video), { timeout: 5_000 }).not.toBeNull();
  const at = (await lastSeeked(video)) as number;
  expect(at).toBeGreaterThanOrEqual(t - 0.05);
  expect(at).toBeLessThanOrEqual(t + 0.6);
}

test.describe("Hướng dẫn sử dụng — trang + trình phát", () => {
  test("h1, 3 vai trò công khai đủ 9 chức năng, mục lục nhảy đúng mục", async ({ page }) => {
    await page.goto("/huong-dan");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Hướng dẫn sử dụng");
    await expect(page).toHaveTitle(/^Hướng dẫn sử dụng/);

    const sv = region(page, "Sinh viên");
    for (const title of ["Đăng nhập", "Đăng ký học phần", "Xếp thời khóa biểu tự động", "Danh sách chờ", "Thời khóa biểu", "Kết quả học tập và lộ trình"]) {
      await expect(sv.getByRole("button", { name: title, exact: true })).toBeVisible();
    }
    await expect(region(page, "Giảng viên").getByRole("heading", { name: "Nhập điểm" })).toBeVisible();
    const pdt = region(page, "Phòng Đào tạo");
    await expect(pdt.getByRole("button", { name: "Mở đợt đăng ký", exact: true })).toBeVisible();
    await expect(pdt.getByRole("button", { name: "Mở lớp học phần", exact: true })).toBeVisible();
    // 1 trình phát / vai trò, mỗi trình phát có video (server render — có src)
    await expect(page.locator("main video")).toHaveCount(3);

    // Trang công khai v3: không có nút chính trong nội dung (nút Đăng nhập ở header)
    await expect(page.locator('main [data-slot="button"][data-variant="default"]')).toHaveCount(0);

    const toc = page.getByRole("navigation", { name: "Mục lục hướng dẫn" });
    await waitForHydration(toc.getByRole("link", { name: "Phòng Đào tạo" }));
    await toc.getByRole("link", { name: "Phòng Đào tạo" }).click();
    await expect(page).toHaveURL(/\/huong-dan#phong-dao-tao$/);
    await expect(pdt.getByRole("heading", { level: 2 })).toBeInViewport();
    await page.evaluate(() => window.scrollTo(0, 0));
    await shot(page, "30-huong-dan");
  });

  test("chọn chức năng → đúng video; bấm bước → tua đúng mốc + đánh dấu bước + đọc cho trình đọc màn hình", async ({ page }) => {
    const g = guide("dang-ky-hoc-phan");
    await page.goto("/huong-dan");
    const sv = region(page, "Sinh viên");
    const video = sv.locator("video");
    const feature = sv.getByRole("button", { name: g.title, exact: true });
    await waitForHydration(feature);
    await feature.click();
    await expect(feature).toHaveAttribute("aria-current", "true");
    await expect(video).toHaveAttribute("src", mediaSrc(g.may, "webm"));
    await expect(video).toHaveAttribute("poster", mediaSrc(g.may, "jpg"));
    await expect(sv.getByRole("link", { name: /^Mở trang này/ })).toHaveAttribute("href", g.pageHref);

    await trackSeeked(video);
    const step = sv.getByRole("button", { name: `Bước 3: ${g.steps[2].label}` });
    await step.click();
    await expectSeekTo(video, g.may.chapters[2].t);
    await expect(step).toHaveAttribute("aria-current", "step");
    await expect(sv.getByRole("status")).toHaveText(`Bước 3/${g.steps.length}: ${g.steps[2].label}`);
    await expect.poll(() => isPaused(video)).toBe(false); // bấm bước = tua + phát
  });

  test("tua khi mạng chậm (~1,5 Mb/s): tua bằng yêu cầu Range giữa tệp (206), xong ≤ 5 s (RT8)", async ({ page }) => {
    // Tệp lớn nhất (~0,5 MB) + bước cuối. Đo thăm dò 16/11: Edge gửi `bytes=0-` rồi `bytes=524288-` (chỉ mục ở cuối tệp)
    // + `bytes=163840-` (đoạn cần tua) → tua xong ~2,8 s; tải tuần tự cả tệp ở 1,5 Mb/s mất ~3 s + độ trễ.
    const g = guide("dang-ky-hoc-phan");
    await page.goto("/huong-dan");
    const sv = region(page, "Sinh viên");
    const feature = sv.getByRole("button", { name: g.title, exact: true });
    await waitForHydration(feature);

    const ranged: { start: number; status: number }[] = [];
    page.on("response", (r) => {
      if (!r.url().includes(`/media/huong-dan/${g.may.file}.webm`)) return;
      const start = Number(/bytes=(\d+)-/.exec(r.request().headers().range ?? "")?.[1] ?? -1);
      ranged.push({ start, status: r.status() });
    });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: 1_500_000 / 8, uploadThroughput: 750_000 / 8 });

    const video = sv.locator("video");
    await trackSeeked(video);
    await feature.click();
    const last = g.steps.length - 1;
    await sv.getByRole("button", { name: `Bước ${last + 1}: ${g.steps[last].label}` }).click();
    await expectSeekTo(video, g.may.chapters[last].t);
    expect(ranged.filter((r) => r.start > 0 && r.status === 206).length, `phải có yêu cầu Range giữa tệp được trả 206: ${JSON.stringify(ranged)}`).toBeGreaterThan(0);
    await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  });

  test("tự phát khi vào khung nhìn, tự dừng khi ra khỏi", async ({ page }) => {
    await page.goto("/huong-dan");
    const video = region(page, "Giảng viên").locator("video");
    await waitForHydration(video);
    await video.scrollIntoViewIfNeeded();
    await expect.poll(() => isPaused(video), { timeout: 8_000 }).toBe(false);
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect.poll(() => isPaused(video)).toBe(true);
  });

  test("rời trang bằng menu (điều hướng phía client, <Activity> giữ trang cũ) → MỌI video dừng (RT11)", async ({ page }) => {
    await page.goto("/huong-dan");
    const sv = region(page, "Sinh viên");
    const video = sv.locator("video");
    // bấm BƯỚC (tua + phát, tất định) — không bấm "Phát": video ở đầu trang có thể vừa tự phát → bấm thành Tạm dừng
    const step2 = sv.getByRole("button", { name: /^Bước 2:/ });
    await waitForHydration(step2);
    await step2.click();
    await expect.poll(() => isPaused(video)).toBe(false);

    await page.getByRole("navigation", { name: "Điều hướng chính" }).getByRole("link", { name: "Giới thiệu" }).click();
    await expect(page).toHaveURL(/\/gioi-thieu$/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Giới thiệu");
    // trang cũ còn trong DOM (ẩn) hay đã gỡ đều được — miễn không còn video nào đang chạy ngầm
    await expect
      .poll(() => page.evaluate(() => [...document.querySelectorAll("video")].every((v) => v.paused)), { timeout: 3_000 })
      .toBe(true);
    await page.waitForTimeout(1_000);
    expect(await page.evaluate(() => [...document.querySelectorAll("video")].every((v) => v.paused))).toBe(true);
  });

  test("bàn phím: Tab tới bước 2, Enter → tua", async ({ page }) => {
    const g = guide("nhap-diem");
    await page.goto("/huong-dan");
    const gv = region(page, "Giảng viên");
    const video = gv.locator("video");
    const step1 = gv.getByRole("button", { name: `Bước 1: ${g.steps[0].label}` });
    const step2 = gv.getByRole("button", { name: `Bước 2: ${g.steps[1].label}` });
    await waitForHydration(step1);
    await trackSeeked(video);
    await step1.focus();
    await page.keyboard.press("Tab");
    await expect(step2).toBeFocused();
    await page.keyboard.press("Enter");
    await expectSeekTo(video, g.may.chapters[1].t);
    await expect(step2).toHaveAttribute("aria-current", "step");
  });

  test("/huong-dan#hang-cho mở đúng chức năng Danh sách chờ", async ({ page }) => {
    const g = guide("hang-cho");
    await page.goto("/huong-dan#hang-cho");
    const sv = region(page, "Sinh viên");
    await expect(sv.getByRole("button", { name: g.title, exact: true })).toHaveAttribute("aria-current", "true");
    await expect(sv.locator("video")).toHaveAttribute("src", mediaSrc(g.may, "webm"));
    await expect(sv.getByRole("button", { name: "Đăng nhập", exact: true })).not.toHaveAttribute("aria-current", "true");
  });

  test("chọn chức năng ghi #id vào URL (tải lại giữ đúng); bấm mục lục không làm mất lựa chọn", async ({ page }) => {
    await page.goto("/huong-dan#hang-cho");
    const sv = region(page, "Sinh viên");
    const pick = sv.getByRole("button", { name: "Thời khóa biểu", exact: true });
    await waitForHydration(pick);
    await pick.click();
    await expect(page).toHaveURL(/\/huong-dan#thoi-khoa-bieu$/);
    await page.reload();
    await expect(sv.getByRole("button", { name: "Thời khóa biểu", exact: true })).toHaveAttribute("aria-current", "true");
    await page.getByRole("navigation", { name: "Mục lục hướng dẫn" }).getByRole("link", { name: "Giảng viên" }).click();
    await expect(page).toHaveURL(/#giang-vien$/);
    await expect(sv.getByRole("button", { name: "Thời khóa biểu", exact: true })).toHaveAttribute("aria-current", "true");
  });

  for (const id of ["ket-qua-lo-trinh", "nhap-diem", "lop-hoc-phan"]) {
    test(`/huong-dan#${id} nhảy tới VIDEO của chức năng (không phải danh sách) và tự phát`, async ({ page }) => {
      const g = guide(id);
      await page.goto(`/huong-dan#${id}`);
      const video = page.locator(`video[src="${mediaSrc(g.may, "webm")}"]`);
      await expect(video).toHaveCount(1);
      await expect(video).toBeInViewport({ ratio: 0.5 });
      await expect.poll(() => isPaused(video), { timeout: 8_000 }).toBe(false);
    });
  }

  test("Xem cỡ lớn: hộp thoại có video ở cùng thời điểm; Esc đóng, thời điểm giữ nguyên", async ({ page }) => {
    const g = guide("dang-ky-hoc-phan");
    await page.goto("/huong-dan");
    const sv = region(page, "Sinh viên");
    // hộp thoại modal làm phần ngoài "trơ" (inert) → không tìm theo vai trò được nữa → trỏ thẳng theo id của mục
    const video = page.locator("#sinh-vien video");
    const feature = sv.getByRole("button", { name: g.title, exact: true });
    await waitForHydration(feature);
    await feature.click();
    await trackSeeked(video);
    await sv.getByRole("button", { name: `Bước 4: ${g.steps[3].label}` }).click();
    await expectSeekTo(video, g.may.chapters[3].t);

    await sv.getByRole("button", { name: "Xem cỡ lớn" }).click();
    const dialog = page.getByRole("dialog", { name: g.title });
    await expect(dialog).toBeVisible();
    const big = dialog.locator("video");
    await expect(big).toHaveAttribute("src", mediaSrc(g.may, "webm"));
    await expect.poll(() => currentTime(big)).toBeGreaterThanOrEqual(g.may.chapters[3].t - 0.05);
    expect(await isPaused(video), "video nhỏ dừng khi xem cỡ lớn").toBe(true);

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    expect(await currentTime(video)).toBeGreaterThanOrEqual(g.may.chapters[3].t - 0.05);
  });

  test("header: trang KHÔNG bị cache dài; tệp media cache 7 ngày (không immutable) + noindex + header bảo mật (RT2)", async ({ request }) => {
    const pageRes = await request.get("/huong-dan");
    expect(pageRes.status()).toBe(200);
    expect(pageRes.headers()["cache-control"] ?? "").not.toMatch(/immutable|max-age=604800/);

    const g = guide("dang-nhap");
    for (const [kind, type] of [["webm", "video/webm"], ["jpg", "image/jpeg"]] as const) {
      const res = await request.get(mediaSrc(g.may, kind));
      expect(res.status()).toBe(200);
      const h = res.headers();
      expect(h["content-type"]).toContain(type);
      expect(h["cache-control"]).toBe("public, max-age=604800");
      expect(h["x-robots-tag"]).toBe("noindex");
      expect(h["x-content-type-options"]).toBe("nosniff");
      expect(h["content-security-policy"]).toContain("default-src 'self'");
    }
  });

  test("câu hỏi thường gặp: mở được, không đẩy người đọc về Phòng Đào tạo thật (RT12)", async ({ page }) => {
    await page.goto("/huong-dan");
    const faq = region(page, "Câu hỏi thường gặp");
    const items = faq.locator("details");
    expect(await items.count()).toBeGreaterThanOrEqual(5);
    await expect(faq).not.toContainText("ntt.edu.vn");
    await expect(faq).not.toContainText(/liên hệ (với )?Phòng (Quản lý )?Đào tạo/i);
    await faq.getByText("Ntt.site có phải cổng chính thức của trường không?").click();
    await expect(faq.getByText("cổng độc lập, không phải trang chính thức của Trường ĐH Nguyễn Tất Thành", { exact: false })).toBeVisible();
  });

  test("menu: header + chân trang có Hướng dẫn; ≥1280px menu đủ 7 mục 1 hàng, 1024px dùng ☰ — không tràn", async ({ page }) => {
    await page.goto("/");
    const nav = page.getByRole("navigation", { name: "Điều hướng chính" });
    const link = nav.getByRole("link", { name: "Hướng dẫn", exact: true });
    await expect(link).toBeVisible();
    await expect(page.locator("footer").getByRole("link", { name: "Hướng dẫn", exact: true })).toHaveAttribute("href", "/huong-dan");
    await waitForHydration(link);
    await link.click();
    await expect(page).toHaveURL(/\/huong-dan$/);
    await expect(link).toHaveAttribute("aria-current", "page");

    // Đo T8.02: 7 mục cần ~828px — chỉ vừa từ 1280px khi logo bỏ dòng phụ; nhỏ hơn thì dùng menu ☰
    for (const width of [1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      for (const url of ["/", "/huong-dan"]) {
        await page.goto(url);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(overflow, `${url} cuộn ngang ở ${width}px`).toBeLessThanOrEqual(0);
        if (width < 1280) {
          await expect(nav).toBeHidden();
          await expect(page.getByRole("button", { name: "Mở menu" })).toBeVisible();
          continue;
        }
        await expect(nav).toBeVisible();
        // cùng 1 hàng, và chữ từng mục không bị bẻ dòng (ép nowrap mà rộng thêm = đang bị bẻ)
        const items = await nav.locator(":scope > ul > li").evaluateAll((lis) =>
          lis.map((li) => {
            const el = li.firstElementChild as HTMLElement;
            const before = el.getBoundingClientRect().width;
            el.style.whiteSpace = "nowrap";
            const grow = el.getBoundingClientRect().width - before;
            el.style.whiteSpace = "";
            return { top: Math.round(li.getBoundingClientRect().top), grow, text: el.textContent };
          }),
        );
        expect(items).toHaveLength(7);
        expect(new Set(items.map((i) => i.top)).size, `menu xuống hàng ở ${width}px`).toBe(1);
        expect(items.filter((i) => i.grow > 1).map((i) => i.text), `chữ trong menu bị bẻ dòng ở ${width}px`).toEqual([]);
        const right = await nav.evaluate((el) => el.getBoundingClientRect().right);
        const toggle = await page.getByRole("banner").getByRole("button", { name: "Chuyển chế độ sáng/tối" }).boundingBox();
        expect(right, "menu đè lên nút đổi giao diện").toBeLessThanOrEqual(toggle!.x + 1);
      }
    }
  });
});

test.describe("Hướng dẫn — điện thoại 412×914", () => {
  test.use({ viewport: { width: 412, height: 914 } });

  test("dùng bản quay dọc (-dt), menu ☰ có Hướng dẫn, không tràn ngang", async ({ page }) => {
    const g = guide("dang-nhap");
    await page.goto("/huong-dan");
    const sv = region(page, "Sinh viên");
    await expect(sv.locator("video")).toHaveAttribute("src", mediaSrc(g.dt!, "webm"));
    await expect(sv.locator("video")).toHaveAttribute("poster", mediaSrc(g.dt!, "jpg"));
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await shot(page, "30-huong-dan-dien-thoai");

    const menuButton = page.getByRole("button", { name: "Mở menu" });
    await waitForHydration(menuButton);
    await menuButton.click();
    await expect(page.getByRole("navigation", { name: "Điều hướng chính (di động)" }).getByRole("link", { name: "Hướng dẫn", exact: true })).toBeVisible();
  });
});

test.describe("Hướng dẫn — không JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("video có controls + src (phát được), chữ các bước hiện, câu hỏi mở được", async ({ page }) => {
    const g = guide("dang-nhap");
    await page.goto("/huong-dan");
    const sv = region(page, "Sinh viên");
    const video = sv.locator("video");
    await expect(video).toHaveAttribute("controls", "");
    await expect(video).toHaveAttribute("src", mediaSrc(g.may, "webm"));
    await expect(sv.getByText(g.steps[1].text)).toBeVisible();
    const faq = region(page, "Câu hỏi thường gặp");
    await faq.getByText("Tôi quên mật khẩu thì làm sao?").click();
    await expect(faq.locator("details[open]")).toHaveCount(1);
  });

  test("điện thoại: khung video đúng tỉ lệ dọc NGAY từ HTML máy chủ (không giật khung)", async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 412, height: 914 } });
    const page = await context.newPage();
    await page.goto("/huong-dan");
    const box = await region(page, "Sinh viên").locator("video").boundingBox();
    const dt = guide("dang-nhap").dt!;
    expect(box).not.toBeNull();
    expect(box!.height / box!.width).toBeCloseTo(dt.height / dt.width, 1);
    await context.close();
  });
});

test.describe("Hướng dẫn — giảm chuyển động", () => {
  test.use({ reducedMotion: "reduce" });

  test("prefers-reduced-motion: vào khung nhìn KHÔNG tự phát, có nút Phát", async ({ page }) => {
    await page.goto("/huong-dan");
    const gv = region(page, "Giảng viên");
    const video = gv.locator("video");
    await waitForHydration(video);
    await video.scrollIntoViewIfNeeded();
    await page.waitForTimeout(1_500);
    expect(await isPaused(video)).toBe(true);
    await expect(gv.getByRole("button", { name: "Phát video" })).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(500);
    expect(await isPaused(video)).toBe(true);
  });
});

for (const c of [
  { role: "sinh viên", auth: AUTH.student, home: "/sinh-vien", anchor: "sinh-vien", section: "Sinh viên" },
  { role: "giảng viên", auth: AUTH.lecturer, home: "/giang-vien", anchor: "giang-vien", section: "Giảng viên" },
  { role: "Phòng Đào tạo", auth: AUTH.admin, home: "/quan-tri", anchor: "phong-dao-tao", section: "Phòng Đào tạo" },
]) {
  test.describe(`Hướng dẫn — từ khu vực ${c.role}`, () => {
    test.use({ storageState: c.auth });

    test(`menu người dùng → Hướng dẫn sử dụng → /huong-dan#${c.anchor}`, async ({ page }) => {
      await page.goto(c.home);
      const trigger = page.getByRole("button", { name: /^Tài khoản:/ });
      await waitForHydration(trigger);
      await trigger.click();
      await page.getByRole("menuitem", { name: "Hướng dẫn sử dụng" }).click();
      await expect(page).toHaveURL(new RegExp(`/huong-dan#${c.anchor}$`));
      await expect(region(page, c.section).getByRole("heading", { level: 2 })).toBeInViewport();
    });
  });
}

test.describe("Hướng dẫn — chế độ tối", () => {
  test.use({ colorScheme: "dark" });

  test("ảnh duyệt giao diện (tối): trang + câu hỏi đang mở", async ({ page }) => {
    await page.goto("/huong-dan");
    await expect(region(page, "Sinh viên").locator("video")).toBeVisible();
    await region(page, "Câu hỏi thường gặp").getByText("Lớp đã đầy thì danh sách chờ hoạt động thế nào?").click();
    await shot(page, "30-huong-dan-toi");
  });
});

// ───────────────────── TRANG CHỦ (T8.03): "Xem nhanh cách dùng" + số đếm ─────────────────────

const readData = (file: string) => JSON.parse(fs.readFileSync(path.join("data", "ntt", file), "utf8"));
/** Số THẬT của 3 thẻ Tra cứu — cùng nguồn với các trang CTĐT / Văn bản / Khoa-Viện. */
const LOOKUPS = [
  { title: "Chương trình đào tạo", value: readData("programs.json").programs.length as number },
  { title: "Văn bản, quy định", value: readData("regulations.json").length as number },
  { title: "Khoa / Viện", value: readData("faculties.json").length as number },
];
/** Tua (bằng code, không phải người dùng) tới 0,2 s trước khi hết — chờ có metadata trước. */
async function seekNearEnd(video: Locator) {
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState >= 1 && Number.isFinite(v.duration)), { timeout: 8_000 }).toBe(true);
  await video.evaluate((v: HTMLVideoElement) => (v.currentTime = v.duration - 0.2));
}
const counter = (page: Page, title: string) => region(page, "Tra cứu").getByRole("listitem").filter({ hasText: title }).locator("[data-count-up]");

test.describe("Trang chủ — Xem nhanh cách dùng (1440×900)", () => {
  test("6 chức năng sinh viên, vẫn 1 nút chính; đổi chức năng đổi video (không đổi URL); Tạm dừng ↔ Phát; link đầy đủ", async ({ page }) => {
    await page.goto("/");
    const q = region(page, "Xem nhanh cách dùng");
    for (const g of GUIDES.filter((x) => x.role === "student")) {
      await expect(q.getByRole("button", { name: g.title, exact: true })).toBeVisible();
    }
    await expect(page.locator('main [data-slot="button"][data-variant="default"]').filter({ visible: true })).toHaveCount(1);

    const video = q.locator("video");
    const pick = q.getByRole("button", { name: "Xếp thời khóa biểu tự động", exact: true });
    await waitForHydration(pick);
    await pick.click();
    await expect(pick).toHaveAttribute("aria-current", "true");
    await expect(video).toHaveAttribute("src", mediaSrc(guide("xep-tkb-tu-dong").may, "webm"));
    expect(new URL(page.url()).hash, "trang chủ không ghi #id vào URL").toBe("");

    await q.getByRole("button", { name: /^Bước 2:/ }).click();
    await expect.poll(() => isPaused(video)).toBe(false);
    await q.getByRole("button", { name: "Tạm dừng video" }).click();
    await expect(q.getByRole("button", { name: "Phát video" })).toBeVisible();
    expect(await isPaused(video)).toBe(true);
    await shot(page, "31-trang-chu-xem-nhanh");

    await q.getByRole("link", { name: "Xem hướng dẫn đầy đủ" }).click();
    await expect(page).toHaveURL(/\/huong-dan$/);
  });

  test("hết video → tự chuyển chức năng kế và phát; đã bấm bước thì hết video KHÔNG tự chuyển (WCAG 2.2.2)", async ({ page }) => {
    await page.goto("/");
    const q = region(page, "Xem nhanh cách dùng");
    const video = q.locator("video");
    await waitForHydration(video);
    await video.scrollIntoViewIfNeeded();
    await expect.poll(() => isPaused(video), { timeout: 8_000 }).toBe(false); // tự phát khi vào khung nhìn
    await expect(q.getByRole("button", { name: "Đăng nhập", exact: true })).toHaveAttribute("aria-current", "true");

    // tua bằng code (không phải người dùng bấm) tới gần cuối → hết → chức năng kế
    await seekNearEnd(video);
    const next = q.getByRole("button", { name: "Đăng ký học phần", exact: true });
    await expect(next).toHaveAttribute("aria-current", "true", { timeout: 5_000 });
    await expect(video).toHaveAttribute("src", mediaSrc(guide("dang-ky-hoc-phan").may, "webm"));
    await expect.poll(() => isPaused(video), { timeout: 8_000 }).toBe(false);
    expect(new URL(page.url()).hash, "tự chuyển không ghi #id vào URL trang chủ").toBe("");

    // người dùng bấm 1 bước → từ đây không tự chuyển nữa
    await q.getByRole("button", { name: /^Bước 1:/ }).click();
    await expect.poll(() => isPaused(video)).toBe(false);
    await seekNearEnd(video);
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.ended), { timeout: 5_000 }).toBe(true);
    await page.waitForTimeout(500);
    await expect(next).toHaveAttribute("aria-current", "true");
  });

  test("số đếm: trước khi cuộn tới là 0, cuộn tới thì đếm lên đúng số thật", async ({ page }) => {
    await page.goto("/");
    await waitForHydration(region(page, "Xem nhanh cách dùng").locator("video"));
    for (const l of LOOKUPS) await expect(counter(page, l.title)).toHaveText("0");
    await region(page, "Tra cứu").scrollIntoViewIfNeeded();
    for (const l of LOOKUPS) await expect(counter(page, l.title)).toHaveText(String(l.value));
  });

  test("số cho trình đọc màn hình luôn là số thật, kể cả khi số trên màn hình đang là 0", async ({ page }) => {
    await page.goto("/");
    await waitForHydration(region(page, "Xem nhanh cách dùng").locator("video"));
    const card = region(page, "Tra cứu").getByRole("listitem").filter({ hasText: "Chương trình đào tạo" });
    await expect(card.locator("[data-count-up]")).toHaveText("0");
    await expect(card.locator("[data-count-up]")).toHaveAttribute("aria-hidden", "true");
    await expect(card.locator(".sr-only")).toHaveText(String(LOOKUPS[0].value));
    await expect(card).toContainText("chương trình");
  });

  test("chỉ bấm Tạm dừng (không bấm bước) cũng thôi tự chuyển", async ({ page }) => {
    await page.goto("/");
    const q = region(page, "Xem nhanh cách dùng");
    const video = q.locator("video");
    await waitForHydration(video);
    await video.scrollIntoViewIfNeeded();
    await expect.poll(() => isPaused(video), { timeout: 8_000 }).toBe(false);
    await q.getByRole("button", { name: "Tạm dừng video" }).click();
    await q.getByRole("button", { name: "Phát video" }).click(); // phát lại → vẫn coi là đã tương tác
    await seekNearEnd(video);
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.ended), { timeout: 5_000 }).toBe(true);
    await page.waitForTimeout(500);
    await expect(q.getByRole("button", { name: "Đăng nhập", exact: true })).toHaveAttribute("aria-current", "true");
  });
});

test.describe("Trang chủ — giảm chuyển động", () => {
  test.use({ reducedMotion: "reduce" });

  test("số đếm hiện số thật ngay, không qua 0; video không tự phát", async ({ page }) => {
    await page.goto("/");
    const video = region(page, "Xem nhanh cách dùng").locator("video");
    await waitForHydration(video);
    await page.waitForTimeout(800);
    for (const l of LOOKUPS) await expect(counter(page, l.title)).toHaveText(String(l.value));
    await video.scrollIntoViewIfNeeded();
    await page.waitForTimeout(1_500);
    expect(await isPaused(video)).toBe(true);
  });
});

test.describe("Trang chủ — không JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("3 thẻ Tra cứu hiện số thật từ máy chủ; video có controls + src", async ({ page }) => {
    await page.goto("/");
    for (const l of LOOKUPS) await expect(counter(page, l.title)).toHaveText(String(l.value));
    await expect(region(page, "Xem nhanh cách dùng").locator("video")).toHaveAttribute("controls", "");
  });
});

// ───────────────────── GIỚI THIỆU (T8.05): "Bên trong một lượt đăng ký" ─────────────────────

test.describe("Giới thiệu — Bên trong một lượt đăng ký", () => {
  test("6 bước đúng thứ tự kiến trúc (giữ chỗ TRƯỚC, transaction SAU) + số liệu đo thật + liên kết video", async ({ page }) => {
    await page.goto("/gioi-thieu");
    const sec = region(page, "Bên trong một lượt đăng ký");
    const steps = sec.locator("ol > li");
    await expect(steps).toHaveCount(6);
    // mỗi bước đúng vị trí (CLAUDE.md mục 6) — đổi thứ tự / nói sai kiến trúc là đỏ
    const expected = [/xem trước/i, /kiểm tra quyền/i, /giữ chỗ trước/i, /transaction/i, /trả chỗ[\s\S]*chuyển chỗ/i, /30 giây/i];
    for (const [i, re] of expected.entries()) await expect(steps.nth(i)).toContainText(re);
    await expect(steps.nth(2)).toContainText(/ngoài transaction|trước khi mở transaction/i);
    // số liệu thật (backend/tests/enrollment + docs/kiem-thu-tai.md)
    await expect(sec).toContainText("20 yêu cầu tranh 5 chỗ");
    await expect(sec).toContainText("135 giây");
    await expect(sec).toContainText("18,2 giây");
    await expect(sec).toContainText("50/50");
    await expect(sec).not.toContainText(/demo|Lộ Trình/);
    await shot(page, "33-gioi-thieu-ben-trong");

    const link = sec.getByRole("link", { name: "Xem video đăng ký học phần" });
    await waitForHydration(link);
    await link.click();
    await expect(page).toHaveURL(/\/huong-dan#dang-ky-hoc-phan$/);
    await expect(region(page, "Sinh viên").getByRole("button", { name: "Đăng ký học phần", exact: true })).toHaveAttribute("aria-current", "true");
  });

  test.describe("giảm chuyển động", () => {
    test.use({ reducedMotion: "reduce" });
    test("không có hiệu ứng chuyển động trong mục", async ({ page }) => {
      await page.goto("/gioi-thieu");
      const sec = region(page, "Bên trong một lượt đăng ký");
      await sec.scrollIntoViewIfNeeded();
      expect(await sec.evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0);
    });
  });
});
