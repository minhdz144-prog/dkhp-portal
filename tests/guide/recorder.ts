import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { Browser, BrowserContext, BrowserContextOptions, Locator, Page } from "@playwright/test";
import { HINTS_KEY, HINTS_OFF_STATE, serializeHints } from "../../src/lib/guide/hints-storage";
import { serializeConsent } from "../../src/lib/privacy/consent";
import { CONSENT_KEY } from "../../src/lib/privacy/registry";

/**
 * BỘ QUAY VIDEO HƯỚNG DẪN (Giai đoạn 8, T8.01) — Playwright `page.screencast` (VP9/WebM, cần ffmpeg của Playwright:
 * `npx playwright install ffmpeg`). Chạy qua `npm run guide:record` (script bọc tự seed trước/sau, chặn DB ≠ dkhp).
 *
 * - Mốc giây từng bước do kịch bản tự ghi (`rec.step(id)`) → khớp hình vì chính kịch bản tạo ra hình.
 * - Thời lượng + mốc được KIỂM trên chính tệp đã ghi (mở bằng Edge, đọc `duration`/`seekable`) — không tin `stop − start`.
 * - Kết quả take ghi vào `test-results/guide-tmp/` (không ghi `src/`, `public/` khi Playwright đang chạy); script bọc
 *   chỉ chuyển take ĐẠT vào `public/media/huong-dan/` + `src/lib/guide/timeline.json` sau khi Playwright thoát.
 */

/**
 * ⚠ RT1: tiêu đề hành động của `showActions` in cả THAM SỐ (`Fill "<mật khẩu>"`) → LUÔN ẩn bằng CSS.
 * Con trỏ chuột + khung tô phần tử vẫn hiện để người xem theo được thao tác. Khóa bằng vitest (`tests/unit/guide.test.ts`).
 */
export const SHOW_ACTIONS_OPTIONS = {
  cursor: "pointer",
  duration: 450,
  style: {
    title: "display: none !important",
    highlight: "outline: 3px solid rgba(13, 148, 136, 0.85); outline-offset: 2px; border-radius: 10px; background: rgba(13, 148, 136, 0.08)",
  },
} as const;

export type GuideDevice = "may" | "dt";

/** Khổ quay: máy tính 1280×800 (bố cục chia đôi của trang đăng ký cần ≥ 1280px), điện thoại 412×914 (số chẵn — RT4). */
export const DEVICES: Record<GuideDevice, { viewport: { width: number; height: number }; isMobile: boolean; hasTouch: boolean }> = {
  may: { viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false },
  dt: { viewport: { width: 412, height: 914 }, isMobile: true, hasTouch: true },
};

/** Cỡ khung video + fps — chốt ở spike P1 (cây quyết định cỡ tệp, plan.md "Ngân sách"). */
export const VIDEO_SETTINGS: Record<GuideDevice, { size: { width: number; height: number }; fps: number }> = {
  may: { size: { width: 1280, height: 800 }, fps: 15 },
  dt: { size: { width: 412, height: 914 }, fps: 15 },
};

/** Phiên đăng nhập của bộ quay (tạo bởi `guide.setup.ts`, đã gitignore). */
export const GUIDE_AUTH = {
  student: "tests/guide/.auth/student.json",
  lecturer: "tests/guide/.auth/lecturer.json",
  admin: "tests/guide/.auth/admin.json",
} as const;

export const GUIDE_TMP = path.join("test-results", "guide-tmp");
export const GUIDE_FRAMES = path.join("test-results", "guide-frames");

export type TakeResult = {
  id: string;
  device: GuideDevice;
  width: number;
  height: number;
  duration: number;
  seekableEnd: number;
  bytes: number;
  hash: string;
  chapters: { id: string; t: number }[];
};

export type Recorder = {
  page: Page;
  /** Bắt đầu bước `id` (cùng id với `steps[].id` trong `src/lib/guide/content.ts`). */
  step(id: string): Promise<void>;
  pause(ms: number): Promise<void>;
  /** Gõ mật khẩu: tắt trang trí hành động trong lúc gõ (RT1, lớp bảo vệ thứ 2 sau `title: display:none`). */
  fillSecret(locator: Locator, value: string): Promise<void>;
  /** Gõ chữ từng phím cho người xem kịp đọc. */
  type(locator: Locator, value: string): Promise<void>;
  /** "Chỉ vào" một kết quả: con trỏ đặt ở góc trên-trái phần tử (đặt giữa thì mũi tên che mất chữ cần đọc). */
  point(locator: Locator): Promise<void>;
};

type GuideOptions = {
  id: string;
  device: GuideDevice;
  baseURL: string;
  /** Tệp phiên đăng nhập (`tests/guide/.auth/*.json`); bỏ trống = chưa đăng nhập. */
  storageState?: string;
  /** Trang mở sẵn (KHÔNG quay) trước khi bắt đầu ghi. */
  startPath: string;
  /** Chờ trang đầu sẵn sàng (vd. chờ tiêu đề thật thay vì skeleton). */
  ready?: (page: Page) => Promise<void>;
  /** Chuẩn bị dữ liệu trước khi quay (không quay) — vd. đăng ký sẵn 4 lớp cho video TKB. */
  prepare?: (page: Page) => Promise<void>;
  /** Hoàn tác SAU khi đã dừng ghi (luôn chạy, kể cả take lỗi). */
  restore?: (page: Page) => Promise<void>;
};

/** Thông báo console được phép (không phải lỗi của ứng dụng). */
const IGNORED_CONSOLE = [/Download the React DevTools/i];

export async function recordGuide(browser: Browser, opts: GuideOptions, body: (rec: Recorder) => Promise<void>): Promise<TakeResult> {
  const { id, device } = opts;
  const name = `${id}-${device}`;
  const d = DEVICES[device];
  const v = VIDEO_SETTINGS[device];
  const tmpVideo = path.resolve(GUIDE_TMP, `${name}.webm`);
  const tmpPoster = path.resolve(GUIDE_TMP, `${name}.jpg`);
  const framesDir = path.resolve(GUIDE_FRAMES, name);
  await fs.mkdir(GUIDE_TMP, { recursive: true });
  await fs.rm(framesDir, { recursive: true, force: true });
  await fs.mkdir(framesDir, { recursive: true });
  await fs.rm(tmpVideo, { force: true });
  await fs.rm(path.resolve(GUIDE_TMP, `${name}.json`), { force: true });

  // Trạng thái gợi ý TẮT (RT5) + đã đồng ý cookie (T9.01, không banner) — ghi qua storageState (không dùng addInitScript:
  // chạy lại mỗi lần điều hướng)
  const storageState = await withGuideStorage(opts.baseURL, opts.storageState);
  const context: BrowserContext = await browser.newContext({
    baseURL: opts.baseURL,
    locale: "vi-VN",
    timezoneId: "Asia/Ho_Chi_Minh",
    colorScheme: "light",
    reducedMotion: "no-preference",
    viewport: d.viewport,
    deviceScaleFactor: 1,
    isMobile: d.isMobile,
    hasTouch: d.hasTouch,
    storageState,
  });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error" && !IGNORED_CONSOLE.some((re) => re.test(msg.text()))) errors.push(`console.error: ${msg.text()}`);
  });

  const chapters: { id: string; t: number }[] = [];
  let latestFrame: Buffer | null = null;
  let t0 = 0;
  let recording = false;
  let frameNo = 0;
  const saveFrame = async (label: string) => {
    if (!latestFrame) return;
    frameNo += 1;
    await fs.writeFile(path.join(framesDir, `${String(frameNo).padStart(2, "0")}-${label}.jpg`), latestFrame);
  };

  try {
    await opts.prepare?.(page);
    // Làm nóng (không quay): tải trang đầu, chờ nội dung thật + React hydrate
    await page.goto(opts.startPath);
    await opts.ready?.(page);
    await page.waitForLoadState("networkidle");

    const before = Date.now();
    await page.screencast.start({
      path: tmpVideo,
      size: v.size,
      fps: v.fps,
      quality: 80,
      onFrame: ({ data }) => {
        latestFrame = data;
      },
    });
    // Bộ ghi đặt t = 0 lúc khởi tạo (trong khoảng [before, sau start]) → mốc tính từ `before`, rồi KIỂM trên tệp thật
    t0 = before;
    recording = true;
    await page.screencast.showActions(SHOW_ACTIONS_OPTIONS);
    await page.waitForTimeout(700); // khung mở đầu tĩnh

    let currentStep = "";
    const rec: Recorder = {
      page,
      async step(stepId) {
        if (currentStep) await saveFrame(`${currentStep}-ket-thuc`);
        currentStep = stepId;
        chapters.push({ id: stepId, t: Math.max(0, (Date.now() - t0) / 1000) });
        await saveFrame(`${stepId}-bat-dau`);
      },
      pause: (ms) => page.waitForTimeout(ms),
      async fillSecret(locator, value) {
        await page.screencast.hideActions();
        await locator.fill(value);
        await page.screencast.showActions(SHOW_ACTIONS_OPTIONS);
        await saveFrame(`${currentStep}-sau-mat-khau`);
      },
      async type(locator, value) {
        await locator.click();
        await locator.fill("");
        await locator.pressSequentially(value, { delay: 70 });
        await saveFrame(`${currentStep}-sau-go`);
      },
      async point(locator) {
        await locator.scrollIntoViewIfNeeded();
        // Gđ 15: điểm (3, 3) nằm NGOÀI góc bo 20px của thẻ v4 → phần tử cha nhận cú rê (Playwright báo "intercepts pointer
        // events"). Lấy điểm gần góc trên-trái nhưng TRONG phần bo: lùi vào 30% bán kính tối đa (14px), không quá nửa cạnh.
        const box = await locator.boundingBox();
        const inset = (side: number) => Math.max(3, Math.min(14, side / 2));
        await locator.hover({ position: box ? { x: inset(box.width), y: inset(box.height) } : { x: 3, y: 3 } });
      },
    };
    try {
      await body(rec);
    } catch (error) {
      // Ảnh lúc lỗi (khung nhìn thật, không phải khung video) để tìm nguyên nhân
      await page.screenshot({ path: path.join(framesDir, "loi.png") }).catch(() => {});
      throw error;
    }
    await page.waitForTimeout(900); // giữ khung cuối cho người xem kịp thấy kết quả
    if (currentStep) await saveFrame(`${currentStep}-ket-thuc`);
    // Ảnh bìa: khung cuối (đã có kết quả) — chụp khi chưa tắt ghi để giống hình trong video
    await page.screenshot({ path: tmpPoster, type: "jpeg", quality: 78, scale: "css" });
    await page.screencast.hideActions();
    await page.screencast.stop();
    recording = false;
    if (errors.length) throw new Error(`Take ${name} có lỗi trên trang:\n${errors.join("\n")}`);
  } finally {
    if (recording) {
      await page.screencast.hideActions().catch(() => {});
      await page.screencast.stop().catch(() => {});
    }
    try {
      await opts.restore?.(page);
    } finally {
      await context.close();
    }
  }

  const media = await measureVideo(browser, tmpVideo, chapters, framesDir);
  const file = await fs.readFile(tmpVideo);
  const result: TakeResult = {
    id,
    device,
    ...media,
    bytes: file.length,
    hash: createHash("sha1").update(file).digest("hex").slice(0, 10),
    chapters: chapters.map((c) => ({ id: c.id, t: Math.round(c.t * 10) / 10 })),
  };
  // Chỉ take ĐẠT mới có tệp .json → script bọc chỉ chuyển take có .json
  await fs.writeFile(path.resolve(GUIDE_TMP, `${name}.json`), JSON.stringify(result, null, 2));
  return result;
}

/** Mở tệp đã ghi bằng Edge: đọc thời lượng thật + chụp khung ở mỗi mốc (để người duyệt `Read` ảnh). */
export async function measureVideo(browser: Browser, file: string, chapters: { id: string; t: number }[], framesDir: string) {
  const context = await browser.newContext({ viewport: { width: 1300, height: 1000 } });
  try {
    const page = await context.newPage();
    await page.goto(pathToFileURL(file).href);
    const video = page.locator("video");
    await video.waitFor();
    const info = await video.evaluate(async (el: HTMLVideoElement) => {
      el.muted = true;
      if (el.readyState < 1) await new Promise((r) => el.addEventListener("loadedmetadata", r, { once: true }));
      return {
        duration: el.duration,
        seekableEnd: el.seekable.length ? el.seekable.end(el.seekable.length - 1) : 0,
        width: el.videoWidth,
        height: el.videoHeight,
      };
    });
    if (!Number.isFinite(info.duration)) throw new Error(`Tệp ${file} không có thời lượng (duration = ${info.duration})`);
    for (const [i, c] of chapters.entries()) {
      await video.evaluate(async (el: HTMLVideoElement, t: number) => {
        el.pause();
        el.currentTime = t;
        await new Promise((r) => el.addEventListener("seeked", r, { once: true }));
      }, Math.min(c.t + 0.6, info.duration - 0.05));
      await video.screenshot({ path: path.join(framesDir, `tep-${String(i + 1).padStart(2, "0")}-${c.id}.jpg`), type: "jpeg", quality: 70 });
    }
    return { ...info, duration: round2(info.duration), seekableEnd: round2(info.seekableEnd) };
  } finally {
    await context.close();
  }
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Thời điểm đồng ý cố định (như E2E) → trạng thái quay lặp lại được. */
const CONSENT_AT = new Date("2026-11-16T00:00:00.000Z");

/**
 * storageState có sẵn (hoặc rỗng) + cho origin của cổng: `ntt.hints` = TẮT, `ntt.consent` = chấp nhận tất cả
 * (video không bao giờ thấy popup gợi ý hay banner cookie).
 */
async function withGuideStorage(baseURL: string, file?: string) {
  const origin = new URL(baseURL).origin;
  const state = file
    ? (JSON.parse(await fs.readFile(file, "utf8")) as { cookies: unknown[]; origins: { origin: string; localStorage: { name: string; value: string }[] }[] })
    : { cookies: [], origins: [] };
  const others = state.origins.filter((o) => o.origin !== origin);
  const mine = state.origins.find((o) => o.origin === origin)?.localStorage.filter((x) => x.name !== HINTS_KEY && x.name !== CONSENT_KEY) ?? [];
  return {
    cookies: state.cookies,
    origins: [
      ...others,
      {
        origin,
        localStorage: [
          ...mine,
          { name: HINTS_KEY, value: serializeHints(HINTS_OFF_STATE) },
          { name: CONSENT_KEY, value: serializeConsent(true, CONSENT_AT) },
        ],
      },
    ],
  } as Exclude<BrowserContextOptions["storageState"], string | undefined>;
}
