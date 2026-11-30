import fs from "node:fs";
import type { BrowserContextOptions } from "@playwright/test";
import { serializeConsent } from "../../src/lib/privacy/consent";
import { CONSENT_KEY } from "../../src/lib/privacy/registry";

/**
 * TRẠNG THÁI LƯU TRỮ CHO E2E (Giai đoạn 9, T9.01) — dùng chung cho `playwright.config.ts` và các spec.
 * Đường dẫn tương đối (không `@/`): tệp này được nạp bởi chính tệp cấu hình Playwright.
 *
 * Mọi project mặc định "ĐÃ ĐỒNG Ý (chấp nhận tất cả)" → banner xin phép cookie không chen vào 136 E2E cũ + ảnh tài liệu;
 * chỉ spec về banner mới dùng ngữ cảnh CHƯA QUYẾT (`EMPTY_STATE`, `withoutConsent`).
 */

export type StorageState = Exclude<BrowserContextOptions["storageState"], string | undefined>;

export const E2E_BASE_URL = process.env.E2E_BASE_URL ?? "http://localhost:3100";

/** Thời điểm đồng ý cố định → tệp phiên lặp lại được giữa các lượt chạy. */
const CONSENT_AT = new Date("2026-11-16T00:00:00.000Z");

/** Ngữ cảnh trống: 0 cookie, localStorage trống = khách lần đầu, chưa quyết. */
export const EMPTY_STATE: StorageState = { cookies: [], origins: [] };

/** Chỉ có bản ghi đồng ý (`prefs`: true = Chấp nhận tất cả, false = Chỉ dùng thiết yếu). */
export function consentState(prefs: boolean, baseURL: string = E2E_BASE_URL): StorageState {
  return {
    cookies: [],
    origins: [{ origin: new URL(baseURL).origin, localStorage: [{ name: CONSENT_KEY, value: serializeConsent(prefs, CONSENT_AT) }] }],
  };
}

/** Tệp phiên đã lưu (AUTH.*) nhưng BỎ bản ghi đồng ý → đã đăng nhập, chưa quyết. Đọc lúc chạy (tệp do project setup tạo). */
export function withoutConsent(file: string): StorageState {
  const state = JSON.parse(fs.readFileSync(file, "utf8")) as StorageState;
  return {
    cookies: state.cookies,
    origins: state.origins.map((o) => ({ ...o, localStorage: o.localStorage.filter((x) => x.name !== CONSENT_KEY) })),
  };
}

/** Tệp phiên đã lưu + ghi đè bản ghi đồng ý (vd. Chỉ dùng thiết yếu). */
export function withConsent(file: string, prefs: boolean, baseURL: string = E2E_BASE_URL): StorageState {
  const base = withoutConsent(file);
  const origin = new URL(baseURL).origin;
  const entry = { name: CONSENT_KEY, value: serializeConsent(prefs, CONSENT_AT) };
  const mine = base.origins.find((o) => o.origin === origin);
  return {
    cookies: base.cookies,
    origins: mine
      ? base.origins.map((o) => (o === mine ? { ...o, localStorage: [...o.localStorage, entry] } : o))
      : [...base.origins, { origin, localStorage: [entry] }],
  };
}
