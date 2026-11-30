import { defineConfig, devices } from "@playwright/test";
import { FAKE_BACKEND_ENV, FAKE_WEB_ENV } from "./scripts/lib/fake-env.mjs";
import { consentState, E2E_BASE_URL } from "./tests/e2e/storage-state";

/**
 * Kiểm thử E2E bằng Playwright, chạy trên MICROSOFT EDGE đã cài sẵn trong máy (`channel: "msedge"`) —
 * không tải thêm trình duyệt. Chạy: `npm run test:e2e` (ẩn) · `npm run test:e2e:ui` (hiện cửa sổ Edge).
 *
 * - Cần dữ liệu demo: `npm run seed` trước.
 * - Dùng dev server cổng 3100 nếu đang chạy, nếu không tự khởi động.
 * - workers = 1: các kịch bản chạm cùng dữ liệu demo + giới hạn 10 lần đăng nhập/phút/IP
 *   → đăng nhập 1 lần mỗi vai trò (project "setup"), lưu phiên vào tests/e2e/.auth/ (đã gitignore).
 * - Mọi kịch bản HOÀN TÁC thay đổi (đăng ký xong thì hủy, dữ liệu thử thì xóa) — không làm hỏng dữ liệu demo.
 * - Giai đoạn 9: MỌI project (kể cả "setup") bắt đầu ở trạng thái "đã đồng ý cookie" → banner không chen vào kịch bản cũ;
 *   tệp phiên AUTH.* sinh từ ngữ cảnh này nên tự mang bản ghi đồng ý. `browser.newContext()` trong spec kế thừa `use`.
 */
const baseURL = E2E_BASE_URL;
// Gđ 12: testkit (tiến trình con của Playwright, KẾ THỪA process.env) tạo đợt nguyện vọng với mã cam kết suy từ LOTTERY_KEY → phải
// CÙNG khóa với backend giả (không thì phân bổ bị từ chối KEY_MISMATCH; `.env.local` có khóa THẬT) + số công cộng giả như backend.
process.env.LOTTERY_KEY = FAKE_BACKEND_ENV.LOTTERY_KEY;
process.env.PUBLIC_RANDOMNESS = FAKE_BACKEND_ENV.PUBLIC_RANDOMNESS;
/**
 * Chạy vào TÊN MIỀN THẬT (Gđ 9, review T9.04): không dọn DB cục bộ, không tự bật server. Chỉ dùng cho ca CHỈ ĐỌC, kèm
 * `--no-deps` để KHÔNG chạy project "setup" (đăng nhập thật):
 * `E2E_BASE_URL=https://<tên miền> npx playwright test privacy.spec -g Khách --no-deps`.
 */
const remote = !["localhost", "127.0.0.1"].includes(new URL(baseURL).hostname);
const edge = { ...devices["Desktop Edge"], channel: "msedge" as const, storageState: consentState(true, baseURL) };

export default defineConfig({
  testDir: "tests/e2e",
  // Dọn dữ liệu thử còn sót trước và sau mỗi lượt chạy (học phần ZZP…, tin [E2E]…, điểm rỗng)
  // + dừng ngay nếu backend :8000 không phải đồ giả (AI, mail, tiền tố mật khẩu — global-setup.ts)
  globalSetup: remote ? undefined : "./tests/e2e/global-setup.ts",
  globalTeardown: remote ? undefined : "./tests/e2e/cleanup.ts",
  outputDir: "test-results",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL,
    locale: "vi-VN",
    timezoneId: "Asia/Ho_Chi_Minh",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "setup", testMatch: /auth\.setup\.ts/, use: edge },
    { name: "edge-desktop", testMatch: /\.spec\.ts/, testIgnore: /mobile\.spec\.ts/, dependencies: ["setup"], use: { ...edge, viewport: { width: 1440, height: 900 } } },
    {
      name: "edge-mobile",
      testMatch: /mobile\.spec\.ts/,
      dependencies: ["setup"],
      // Khổ điện thoại (gần Pixel 7) nhưng vẫn chạy bằng Edge
      use: { ...edge, viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
    },
  ],
  // 2 dịch vụ (Giai đoạn 6): backend FastAPI (8000) + giao diện Next (3100). Đang chạy sẵn thì dùng lại.
  webServer: remote
    ? undefined
    : [
        {
          command: "uv run --directory backend uvicorn app.main:app --port 8000 --no-proxy-headers",
          url: "http://127.0.0.1:8000/health",
          reuseExistingServer: true,
          // Gđ 10–11: AI giả + mail giả + tiền tố mật khẩu thử + trần cao (bộ env DUY NHẤT: scripts/lib/fake-env.mjs). Backend
          // chạy sẵn → env này vô tác dụng → global-setup.ts hỏi `/health` và dừng nếu không phải đồ giả.
          env: FAKE_BACKEND_ENV,
          timeout: 120_000,
        },
        {
          command: "npx next dev -p 3100",
          url: baseURL,
          reuseExistingServer: true,
          env: FAKE_WEB_ENV,
          timeout: 180_000,
        },
      ],
});
