import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  FAKE_BACKEND_ENV,
  lotteryKeyId,
  notFake,
  paymentKeyId,
  TEST_LOTTERY_KEY,
  TEST_PASSWORD_PREFIX,
  TEST_TMN_CODE,
  TEST_VNPAY_SECRET,
} from "../../scripts/lib/fake-env.mjs";

const KEY_ID = lotteryKeyId(TEST_LOTTERY_KEY);
const PAY_ID = paymentKeyId(TEST_VNPAY_SECRET);
const FAKE = { db: "dkhp", ai: "fake", mail: "fake", initialPassword: "test", randomness: "fake", lotteryKey: KEY_ID, payment: "fake", paymentKey: PAY_ID };

/** Bộ env kiểm thử dùng chung (T11.03, red team #7): 1 nguồn duy nhất, và chốt dừng khi backend không phải đồ giả. */
describe("fake-env", () => {
  it("backend đúng đồ giả → không có vấn đề", () => {
    expect(notFake(FAKE)).toEqual([]);
  });

  it.each([
    [{ ...FAKE, ai: "gemini" }, "ai"],
    [{ ...FAKE, mail: "smtp" }, "mail"],
    [{ ...FAKE, initialPassword: "on" }, "initialPassword"],
    [{ ai: "fake", mail: "fake" }, "initialPassword"], // backend cũ chưa có trường này
    [{ ...FAKE, mail: "off", initialPassword: "off" }, "mail"],
    [{ ...FAKE, randomness: "drand" }, "randomness"], // Gđ 12: không gọi drand thật khi kiểm thử
    [{ ...FAKE, lotteryKey: "abcdef012345" }, "lotteryKey"], // khóa bốc thăm khác testkit → mã cam kết lệch
    [{ ...FAKE, payment: "vnpay" }, "payment"], // Gđ 14: E2E/quay video KHÔNG gọi VNPay thật
    [{ ...FAKE, paymentKey: "abcdef012345" }, "paymentKey"], // ký bằng bí mật khác bí mật THỬ
  ])("%j → dừng vì %s", (health, key) => {
    expect(notFake(health).some((p: string) => p.startsWith(key))).toBe(true);
  });

  it("backend không phản hồi → dừng", () => {
    expect(notFake(null)).toHaveLength(1);
  });

  it("tiền tố thử trùng hằng số phía Python", () => {
    const py = readFileSync("backend/app/core/config.py", "utf8");
    expect(py).toContain(`TEST_PASSWORD_PREFIX = "${TEST_PASSWORD_PREFIX}"`);
    expect(FAKE_BACKEND_ENV.DEFAULT_PASSWORD_PREFIX).toBe(TEST_PASSWORD_PREFIX);
  });

  it("mã nhận dạng khóa bốc thăm cùng công thức với Python", () => {
    const py = readFileSync("backend/app/core/config.py", "utf8");
    expect(py).toContain('f"NTT-NV/1/key-id|{key}"');
    expect(KEY_ID).toMatch(/^[0-9a-f]{12}$/);
    expect(lotteryKeyId("")).toBe("");
    expect(FAKE_BACKEND_ENV.LOTTERY_KEY).toBe(TEST_LOTTERY_KEY);
  });

  it("V8 — thanh toán: bí mật THỬ ≡ Python, cùng công thức mã nhận dạng, trần thanh toán cao", () => {
    const py = readFileSync("backend/app/payments/vnpay.py", "utf8");
    expect(py).toContain(`TEST_VNPAY_SECRET = "${TEST_VNPAY_SECRET}"`);
    expect(py).toContain(`TEST_TMN_CODE = "${TEST_TMN_CODE}"`);
    expect(readFileSync("backend/app/core/config.py", "utf8")).toContain('f"NTT-PAY/1/key-id|{cfg.secret}"');
    expect(PAY_ID).toMatch(/^[0-9a-f]{12}$/);
    expect(FAKE_BACKEND_ENV).toMatchObject({ PAYMENT_PROVIDER: "fake", VNPAY_TMN_CODE: TEST_TMN_CODE, VNPAY_HASH_SECRET: TEST_VNPAY_SECRET });
    expect(Number(FAKE_BACKEND_ENV.PAYMENT_CREATES_PER_HOUR)).toBeGreaterThanOrEqual(10_000);
    expect(Number(FAKE_BACKEND_ENV.PAYMENT_QUERIES_PER_HOUR)).toBeGreaterThanOrEqual(10_000);
  });

  it("mọi nơi bật backend kiểm thử dùng CHUNG bộ này (không bản sao biến)", () => {
    for (const file of ["playwright.config.ts", "playwright.guide.config.ts", "scripts/guide-record.mjs", "scripts/e2e-on-build.mjs", "tests/e2e/global-setup.ts"]) {
      const src = readFileSync(file, "utf8");
      expect(src, file).toContain("fake-env.mjs");
      expect(src, `${file}: không tự khai lại biến`).not.toMatch(/AI_PROVIDER\s*:|MAIL_PROVIDER\s*:|PUBLIC_RANDOMNESS\s*:|LOTTERY_KEY\s*:|PAYMENT_PROVIDER\s*:/);
    }
  });
});
