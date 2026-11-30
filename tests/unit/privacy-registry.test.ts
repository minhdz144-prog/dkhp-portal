import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { HINTS_KEY } from "@/lib/guide/hints-storage";
import { PREFS_KEYS } from "@/lib/privacy/consent";
import { COOKIE_REGISTRY, CONSENT_KEY, LEGACY_THEME_KEY, THEME_KEY } from "@/lib/privacy/registry";
import { ROLE_COOKIE, SESSION_COOKIE } from "@/lib/session-cookies";

/**
 * DANH MỤC LƯU TRỮ (Giai đoạn 9, T9.01) — MỘT nguồn cho trang /quyen-rieng-tu, danh sách khóa cần xóa khi từ chối, và E2E
 * "hợp đồng cookie". Ca tĩnh cuối tệp canh: tệp mới nào trong `src/` chạm API lưu trữ của trình duyệt mà chưa được ghi lý do
 * ở đây → đỏ (bắt người viết cập nhật danh mục).
 */
describe("COOKIE_REGISTRY — danh mục lưu trữ", () => {
  it("đúng 5 mục, tên + loại + nhóm theo số đo (plan.md 'Hiện trạng ĐO THẬT')", () => {
    expect(COOKIE_REGISTRY.map((e) => [e.name, e.kind, e.category])).toEqual([
      [SESSION_COOKIE, "cookie", "essential"],
      [ROLE_COOKIE, "cookie", "essential"],
      [CONSENT_KEY, "localStorage", "essential"],
      [THEME_KEY, "localStorage", "prefs"],
      [HINTS_KEY, "localStorage", "prefs"],
    ]);
  });

  it("tên duy nhất; khóa mới có tiền tố ntt.; khóa cũ của next-themes KHÔNG có trong danh mục", () => {
    const names = COOKIE_REGISTRY.map((e) => e.name);
    expect(new Set(names).size).toBe(names.length);
    expect(CONSENT_KEY).toBe("ntt.consent");
    expect(THEME_KEY).toBe("ntt.theme");
    expect(LEGACY_THEME_KEY).toBe("theme");
    expect(names).not.toContain(LEGACY_THEME_KEY);
  });

  it("mục nào cũng có mục đích + thời hạn + nơi ghi (tệp có thật)", () => {
    for (const e of COOKIE_REGISTRY) {
      expect(e.purpose.trim().length, `${e.name}: mục đích`).toBeGreaterThan(10);
      expect(e.duration.trim().length, `${e.name}: thời hạn`).toBeGreaterThan(3);
      expect(e.setBy.length, `${e.name}: nơi ghi`).toBeGreaterThan(0);
      for (const file of e.setBy) expect(fs.existsSync(path.join(process.cwd(), file)), `${e.name}: ${file}`).toBe(true);
    }
  });

  it("lt_role: ghi ở Server Action đăng nhập VÀ ở proxy (red team #3)", () => {
    const role = COOKIE_REGISTRY.find((e) => e.name === ROLE_COOKIE)!;
    expect(role.setBy).toEqual(expect.arrayContaining(["src/server/actions/auth.ts", "src/proxy.ts"]));
  });

  it("thời hạn cookie theo số đo: 7 ngày (session_ttl_days), không viết 'theo phiên' cho lt_session", () => {
    const session = COOKIE_REGISTRY.find((e) => e.name === SESSION_COOKIE)!;
    expect(session.duration).toMatch(/7 ngày/);
    const role = COOKIE_REGISTRY.find((e) => e.name === ROLE_COOKIE)!;
    expect(role.duration).toMatch(/7 ngày/);
    expect(role.duration).toMatch(/đóng trình duyệt/); // proxy ghi lại không `expires` → cookie phiên (đo ở E2E)
  });

  it("PREFS_KEYS = mọi khóa nhóm 'Ghi nhớ tùy chọn' (xóa khi từ chối / rút lại)", () => {
    expect([...PREFS_KEYS].sort()).toEqual([HINTS_KEY, THEME_KEY].sort());
  });
});

/**
 * Mẫu chạm API lưu trữ của trình duyệt / cookie phía máy chủ. Chữ đứng ngay trước dấu nháy đóng (`kind: "localStorage"` —
 * dữ liệu của danh mục) không tính; `window.localStorage`, `const ls = localStorage;` thì tính.
 */
const STORAGE_API = /\b(localStorage|sessionStorage|indexedDB)\b(?!["'`])|document\.cookie|\bcookies\(\)|\.cookies\.set\(|jar\.set\(/;

/** Bỏ chú thích (`/* … *\/`, `// …`) để chữ "localStorage" trong chú thích không tính. Không bỏ `//` sau `:` (URL). */
export function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1");
}

/**
 * Tệp được phép chạm lưu trữ + lý do. Thêm tệp mới → thêm vào đây CÙNG commit, kèm mục danh mục nếu có khóa mới.
 * KHÔNG bao phủ thư viện trong node_modules (từ T9.02 không còn thư viện nào ghi localStorage — next-themes đã gỡ).
 */
const ALLOWED: Record<string, string> = {
  "src/components/features/consent/consent-store.ts": "ghi ntt.consent; xóa khóa nhóm Ghi nhớ tùy chọn khi từ chối",
  "src/components/features/guide/first-visit-hint.tsx": "ntt.hints (chỉ render khi được phép)",
  "src/components/features/guide/hints-reset.tsx": "ntt.hints (Bật lại gợi ý)",
  "src/components/theme/theme-provider.tsx": "ntt.theme — chỉ ghi khi được phép, không ghi khi nhận sự kiện storage",
  "src/lib/theme/theme-core.ts": "script đầu trang: ĐỌC ntt.consent, rồi ntt.theme chỉ khi được phép",
  "src/lib/api/server.ts": "ĐỌC cookie phiên để chuyển tiếp cho backend (không ghi)",
  "src/lib/auth-guard.ts": "ĐỌC cookie phiên (không ghi)",
  "src/proxy.ts": "ghi lại / xóa lt_role, lt_session",
  "src/server/actions/auth.ts": "ghi / xóa lt_session, lt_role",
};

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const full = path.join(dir, d.name);
    if (d.isDirectory()) return walk(full);
    return /\.(ts|tsx|js|jsx|mjs)$/.test(d.name) ? [full] : [];
  });
}

describe("quét tĩnh: tệp chạm lưu trữ của trình duyệt = danh sách cho phép", () => {
  const root = process.cwd();
  const touching = walk(path.join(root, "src"))
    .filter((f) => STORAGE_API.test(stripComments(fs.readFileSync(f, "utf8"))))
    .map((f) => path.relative(root, f).split(path.sep).join("/"))
    .sort();

  it("đúng tập tệp đã ghi lý do (không thừa, không thiếu)", () => {
    expect(touching).toEqual(Object.keys(ALLOWED).sort());
  });

  it("tự kiểm: chú thích không tính, mã thật thì tính, URL trong chuỗi không bị cắt nhầm", () => {
    expect(STORAGE_API.test(stripComments("// ghi localStorage\n/* sessionStorage */ const a = 1;"))).toBe(false);
    expect(STORAGE_API.test(stripComments("const x = 1; // localStorage"))).toBe(false);
    expect(STORAGE_API.test(stripComments("window.localStorage.setItem(k, v);"))).toBe(true);
    expect(STORAGE_API.test(stripComments('const u = "http://x"; const jar = await cookies();'))).toBe(true);
    expect(STORAGE_API.test(stripComments("const m = new Map(); m.set(1, 2);"))).toBe(false); // red team #6
    expect(STORAGE_API.test(stripComments('const e = { kind: "localStorage" };'))).toBe(false);
    expect(STORAGE_API.test(stripComments("const ls = window.sessionStorage;"))).toBe(true);
  });
});
