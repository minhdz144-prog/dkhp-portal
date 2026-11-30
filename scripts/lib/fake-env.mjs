/**
 * BỘ BIẾN MÔI TRƯỜNG KIỂM THỬ DUY NHẤT (T11.03, red team #7) — dùng chung cho `playwright.config.ts`,
 * `playwright.guide.config.ts`, `scripts/guide-record.mjs`, `scripts/e2e-on-build.mjs`, `tests/e2e/global-setup.ts`.
 *
 * Trước đây có 2 bản sao bộ env AI (E2E và quay video) — thêm 1 biến ở 1 nơi là nơi kia gọi dịch vụ thật. Backend đang chạy
 * SẴN thì env này vô tác dụng (`reuseExistingServer`) → phải hỏi `/health` (kèm khóa nội bộ) rồi DỪNG nếu không phải đồ giả.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

/** Khóa bốc thăm của KIỂM THỬ (Gđ 12) — cố định, không bao giờ dùng ở bản deploy. testkit (tiến trình con của Playwright)
 *  cũng phải dùng ĐÚNG khóa này → `playwright.config.ts` đặt vào `process.env` (khác khóa → mã cam kết lệch). */
export const TEST_LOTTERY_KEY = `e2e-lottery-key-${"1".repeat(48)}`;

/** Mã nhận dạng khóa — CÙNG công thức `lottery_key_id` ở `backend/app/core/config.py` (vitest đối chiếu). */
export function lotteryKeyId(key) {
  return key ? createHash("sha256").update(`NTT-NV/1/key-id|${key}`).digest("hex").slice(0, 12) : "";
}

/** Cổng thanh toán của KIỂM THỬ (Gđ 14): mã website + bí mật THỬ cố định — trùng `backend/app/payments/vnpay.py` (vitest đối
 *  chiếu). Backend chế độ `fake` LUÔN ký bằng bí mật này; cấu hình Vercel từ chối nó (RT5). */
export const TEST_TMN_CODE = "E2ETEST1";
export const TEST_VNPAY_SECRET = "NTTSITE-E2E-ONLY-vnpay-test-secret-0000000000000000";

/** Mã nhận dạng bí mật VNPay — CÙNG công thức `payment_key_id` ở `backend/app/core/config.py`. */
export function paymentKeyId(secret) {
  return secret ? createHash("sha256").update(`NTT-PAY/1/key-id|${secret}`).digest("hex").slice(0, 12) : "";
}

/** Tiền tố mật khẩu ban đầu của KIỂM THỬ — trùng `TEST_PASSWORD_PREFIX` ở `backend/app/core/config.py` (vitest đối chiếu). */
export const TEST_PASSWORD_PREFIX = "E2e@";
/** Tên miền email "trường cấp" của KIỂM THỬ (RFC 2606: `.example` không bao giờ có thật). */
export const TEST_EMAIL_DOMAIN = "truong.example";

/**
 * Backend FastAPI khi kiểm thử / quay video: AI giả, mail giả, tiền tố thử, trần rất cao.
 * @type {Record<string, string>}
 */
export const FAKE_BACKEND_ENV = {
  AI_PROVIDER: "fake",
  AI_USER_PER_MINUTE: "1000",
  AI_USER_PER_DAY: "100000",
  AI_GLOBAL_CALLS_PER_DAY: "1000000",
  AI_GLOBAL_CALLS_PER_MINUTE: "100000",
  MAIL_PROVIDER: "fake",
  DEFAULT_PASSWORD_PREFIX: TEST_PASSWORD_PREFIX,
  EDU_EMAIL_DOMAINS: TEST_EMAIL_DOMAIN,
  // Mail giả: cho mọi địa chỉ của miền thử (ký tự đại diện chỉ có tác dụng với mail giả) + trần cao để chạy lặp lại
  MAIL_ALLOWED_RECIPIENTS: `*@${TEST_EMAIL_DOMAIN}`,
  MAIL_PER_DAY: "100000",
  RESET_IP_PER_15MIN: "100000",
  RESET_ACCOUNT_PER_HOUR: "1000",
  RESET_ACCOUNT_PER_DAY: "1000",
  RESET_CONFIRM_PER_MINUTE: "10000",
  // Gđ 12: số ngẫu nhiên công cộng GIẢ (có ngay, không gọi drand) + khóa bốc thăm thử + trần lưu nguyện vọng cao
  PUBLIC_RANDOMNESS: "fake",
  LOTTERY_KEY: TEST_LOTTERY_KEY,
  PREFERENCE_SAVES_PER_HOUR: "100000",
  // Gđ 14: cổng thanh toán GIẢ LẬP + mã/bí mật THỬ + trần cao (E2E chạy lặp lại không chạm 10 lệnh/giờ — RT9)
  PAYMENT_PROVIDER: "fake",
  VNPAY_TMN_CODE: TEST_TMN_CODE,
  VNPAY_HASH_SECRET: TEST_VNPAY_SECRET,
  PAYMENT_RETURN_URL: "",
  PAYMENT_CREATES_PER_HOUR: "100000",
  PAYMENT_QUERIES_PER_HOUR: "100000",
};

/**
 * Next (lúc build + lúc chạy) khi kiểm thử.
 * @type {Record<string, string>}
 */
export const FAKE_WEB_ENV = { PASSWORD_RESET_ENABLED: "1" };

/** Những gì `/health` phải báo khi backend là đồ giả. */
const EXPECTED = {
  ai: "fake",
  mail: "fake",
  initialPassword: "test",
  randomness: "fake",
  lotteryKey: lotteryKeyId(TEST_LOTTERY_KEY),
  payment: "fake",
  paymentKey: paymentKeyId(TEST_VNPAY_SECRET),
};

/** Khóa nội bộ: biến môi trường > `.env.local` — `/health` chỉ báo chế độ khi có khóa. */
export function internalKey() {
  if (process.env.INTERNAL_API_KEY) return process.env.INTERNAL_API_KEY;
  try {
    const line = readFileSync(".env.local", "utf8")
      .split(/\r?\n/)
      .find((l) => l.startsWith("INTERNAL_API_KEY="));
    return line ? line.slice("INTERNAL_API_KEY=".length).trim().replace(/^["']|["']$/g, "") : "";
  } catch {
    return "";
  }
}

/** `data` của `/health` (có khóa nội bộ); null = backend chưa chạy / không đọc được. */
export async function backendHealth(api = "http://127.0.0.1:8000") {
  try {
    const res = await fetch(`${api}/health`, { headers: { "x-internal-key": internalKey() } });
    if (!res.ok) return null;
    return (await res.json())?.data ?? null;
  } catch {
    return null;
  }
}

/** Các điểm backend KHÔNG phải đồ giả (rỗng = an toàn để chạy kiểm thử / quay video). Hàm thuần — vitest kiểm. */
export function notFake(health) {
  if (!health) return ["backend không phản hồi /health (hoặc sai khóa nội bộ)"];
  return Object.entries(EXPECTED)
    .filter(([key, want]) => health[key] !== want)
    .map(([key, want]) => `${key} = "${health[key] ?? "không rõ"}" (cần "${want}")`);
}

/** Ném lỗi nếu backend đang chạy không phải đồ giả. */
export async function assertFakeBackend(api = "http://127.0.0.1:8000") {
  const problems = notFake(await backendHealth(api));
  if (problems.length > 0) {
    throw new Error(
      `Backend ${api} không ở chế độ kiểm thử: ${problems.join("; ")} — tắt nó (Playwright / bộ quay tự bật backend giả khi ` +
        "cổng 8000 trống) hoặc chạy với bộ biến trong scripts/lib/fake-env.mjs.",
    );
  }
}
