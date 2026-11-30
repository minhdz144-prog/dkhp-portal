import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  CONSENT_VERSION,
  isDecided,
  parseConsent,
  prefsAllowed,
  serializeConsent,
  type ConsentSnapshot,
} from "@/lib/privacy/consent";

/**
 * BẢN GHI ĐỒNG Ý COOKIE (Giai đoạn 9, T9.01): `ntt.consent` = `{ v: 1, prefs: boolean, at: ISO }`.
 * Mọi giá trị lạ → `null` = CHƯA QUYẾT (hỏi lại) — im lặng / dữ liệu hỏng KHÔNG bao giờ được coi là đồng ý.
 */
describe("consent — bản ghi đồng ý", () => {
  it("phiên bản hiện tại = 1", () => {
    expect(CONSENT_VERSION).toBe(1);
  });

  it.each([null, undefined, "", "x", "{}", "[]", "null", "1", "true"])("giá trị lạ %j → null (chưa quyết)", (raw) => {
    expect(parseConsent(raw)).toBeNull();
  });

  it.each([
    ["phiên bản khác (cũ)", { v: 0, prefs: true, at: "2026-11-16T00:00:00.000Z" }],
    ["phiên bản khác (mới)", { v: 2, prefs: true, at: "2026-11-16T00:00:00.000Z" }],
    ["prefs không phải boolean", { v: 1, prefs: "true", at: "2026-11-16T00:00:00.000Z" }],
    ["prefs thiếu", { v: 1, at: "2026-11-16T00:00:00.000Z" }],
    ["at không phải chuỗi", { v: 1, prefs: false, at: 123 }],
    ["at thiếu", { v: 1, prefs: false }],
  ])("%s → null (chính sách đổi thì hỏi lại)", (_label, value) => {
    expect(parseConsent(JSON.stringify(value))).toBeNull();
  });

  it.each([true, false])("serialize → parse giữ nguyên prefs=%s và thời điểm", (prefs) => {
    const now = new Date("2026-11-16T07:30:00.000Z");
    const state = parseConsent(serializeConsent(prefs, now));
    expect(state).toEqual({ v: 1, prefs, at: "2026-11-16T07:30:00.000Z" });
  });

  it("serialize không cần truyền giờ (mặc định bây giờ)", () => {
    const state = parseConsent(serializeConsent(true));
    expect(state?.prefs).toBe(true);
    expect(Number.isNaN(Date.parse(state!.at))).toBe(false);
  });

  const cases: [string, ConsentSnapshot, boolean, boolean][] = [
    ["chưa hydrate (máy chủ)", "unknown", false, false],
    ["chưa quyết", null, false, false],
    ["chỉ thiết yếu", { v: 1, prefs: false, at: "2026-11-16T00:00:00.000Z" }, true, false],
    ["chấp nhận tất cả", { v: 1, prefs: true, at: "2026-11-16T00:00:00.000Z" }, true, true],
  ];
  it.each(cases)("%s → đã quyết=%s, được ghi nhớ tùy chọn=%s (im lặng ≠ đồng ý)", (_label, snap, decided, allowed) => {
    expect(isDecided(snap)).toBe(decided);
    expect(prefsAllowed(snap)).toBe(allowed);
  });
});

/**
 * Chọn xong trên banner / đóng hộp cài đặt → focus về `<main>` đang hiện (`focusMain`). `<main>` không có `tabIndex` thì
 * `.focus()` không có tác dụng → focus rơi về `<body>` (review T9.04: trang 404, trang lỗi). Quét mọi `<main` trong `src/`.
 */
describe("mọi <main> nhận được focus bằng mã (tabIndex={-1})", () => {
  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
      const full = path.join(dir, d.name);
      return d.isDirectory() ? walk(full) : d.name.endsWith(".tsx") ? [full] : [];
    });
  const mains = walk(path.join(process.cwd(), "src")).flatMap((file) =>
    // bỏ chú thích (`<main>` hay được nhắc trong chú thích) trước khi tìm thẻ thật
    [...fs.readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "").matchAll(/<main\b[^>]*>/g)].map((m) => ({
      file: path.relative(process.cwd(), file),
      tag: m[0],
    })),
  );

  it("tìm thấy các khung (công khai, đăng nhập, khu vực, 404, lỗi)", () => {
    expect(mains.length).toBeGreaterThanOrEqual(5);
  });

  it.each(mains.map((m) => [m.file, m.tag]))("%s", (_file, tag) => {
    expect(tag).toContain("tabIndex={-1}");
  });
});
