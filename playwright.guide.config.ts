import { defineConfig, devices } from "@playwright/test";
import { FAKE_BACKEND_ENV, FAKE_WEB_ENV } from "./scripts/lib/fake-env.mjs";
import { consentState } from "./tests/e2e/storage-state";

/**
 * CẤU HÌNH QUAY VIDEO HƯỚNG DẪN (Giai đoạn 8) — KHÔNG chạy trực tiếp; dùng `npm run guide:record`
 * (scripts/guide-record.mjs: chặn DB ≠ dkhp → seed → build → quay → LUÔN seed lại).
 *
 * - Quay trên BẢN BUILD (`next start -p 3200`) — `next dev` chèn nút "N"/lớp lỗi của Next vào hình (red team RT3).
 * - Phiên đăng nhập riêng (`tests/guide/.auth/`, project "guide-setup"): 3 lần đăng nhập, không lần sai cố ý (RT9).
 * - timeout 180 s: làm nóng + quay ≤ 45 s + đo tệp + hoàn tác (RT7).
 */
const baseURL = process.env.GUIDE_BASE_URL ?? "http://localhost:3200";
// Gđ 12: testkit (tiến trình con, KẾ THỪA process.env) tạo đợt nguyện vọng bằng LOTTERY_KEY → CÙNG khóa với backend giả
process.env.LOTTERY_KEY = FAKE_BACKEND_ENV.LOTTERY_KEY;
process.env.PUBLIC_RANDOMNESS = FAKE_BACKEND_ENV.PUBLIC_RANDOMNESS;
// --lang=vi-VN: ô ngày giờ gốc của trình duyệt hiện theo NGÔN NGỮ TRÌNH DUYỆT (không theo `locale` của context) →
// thiếu cờ này video hiện "01/04/2027 08:00 AM" (kiểu Mỹ — người xem đọc thành 1/4). Đo ở video "Mở đợt đăng ký" (T8.01).
// storageState: đã đồng ý cookie (T9.01) → phiên `tests/guide/.auth/*` không bao giờ thấy banner; take tự ghi thêm trong
// `recorder.ts` (`withGuideStorage`) cho cả video chưa đăng nhập
const edge = {
  ...devices["Desktop Edge"],
  channel: "msedge" as const,
  launchOptions: { args: ["--lang=vi-VN"] },
  storageState: consentState(true, baseURL),
};

export default defineConfig({
  testDir: "tests/guide",
  globalSetup: "./tests/e2e/cleanup.ts",
  globalTeardown: "./tests/e2e/cleanup.ts",
  outputDir: "test-results/guide-run",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 180_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  // trace PHẢI tắt: trace dùng chung screencast của trang và bật TRƯỚC với cỡ mặc định 800 px → video bị khung nhỏ
  // + viền xám (đo ở spike P1: khung 800×500 trong video 1024×640)
  // actionTimeout: thao tác chờ mãi (vd. hover nút bị vô hiệu) phải lỗi nhanh thay vì ăn hết 180 s của take
  use: { baseURL, locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh", trace: "off", screenshot: "off", video: "off", actionTimeout: 20_000 },
  projects: [
    { name: "guide-setup", testMatch: /guide\.setup\.ts/, use: edge },
    { name: "guide", testMatch: /\.record\.ts/, dependencies: ["guide-setup"], use: edge },
  ],
  webServer: [
    {
      command: "uv run --directory backend uvicorn app.main:app --port 8000 --no-proxy-headers",
      url: "http://127.0.0.1:8000/health",
      reuseExistingServer: true,
      timeout: 120_000,
      // Quay video không bao giờ gọi Gemini / gửi mail thật — cùng bộ env với E2E (scripts/lib/fake-env.mjs)
      env: FAKE_BACKEND_ENV,
    },
    {
      // Bản build có sẵn (script bọc chạy `next build` trước) — không dùng lại server đang chạy (có thể là bản dev)
      command: "npx next start -p 3200",
      url: baseURL,
      reuseExistingServer: false,
      env: FAKE_WEB_ENV,
      timeout: 120_000,
    },
  ],
});
