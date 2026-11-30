import { describe, expect, it } from "vitest";
import { serializeConsent } from "@/lib/privacy/consent";
import { CONSENT_KEY, LEGACY_THEME_KEY, THEME_KEY } from "@/lib/privacy/registry";
import { isThemePref, parseThemePref, resolveTheme, themeBootScript } from "@/lib/theme/theme-core";

/**
 * BỘ GIAO DIỆN SÁNG/TỐI TỰ VIẾT (Giai đoạn 9, T9.02 — thay next-themes). Script đầu trang chạy TRƯỚC khi vẽ:
 * CHỈ đọc `ntt.theme` khi bản ghi đồng ý cho phép "Ghi nhớ tùy chọn"; mọi lỗi → theo hệ điều hành, không ném.
 */

type FakeEnv = { html: { classes: Set<string>; colorScheme: string }; run: () => void };

/** Chạy chuỗi script trên `document` / `localStorage` / `matchMedia` giả (môi trường vitest là node). */
function bootEnv(store: Record<string, string> | "throws", systemDark: boolean, initialClasses: string[] = []): FakeEnv {
  const classes = new Set(initialClasses);
  const html = {
    classes,
    colorScheme: "",
  };
  const documentElement = {
    classList: {
      add: (...c: string[]) => c.forEach((x) => classes.add(x)),
      remove: (...c: string[]) => c.forEach((x) => classes.delete(x)),
    },
    style: {
      set colorScheme(v: string) {
        html.colorScheme = v;
      },
      get colorScheme() {
        return html.colorScheme;
      },
    },
  };
  const localStorage = {
    getItem: (k: string) => {
      if (store === "throws") throw new Error("SecurityError");
      return k in store ? store[k] : null;
    },
  };
  const window = { matchMedia: (q: string) => ({ matches: q.includes("dark") && systemDark }) };
  const fn = new Function("document", "localStorage", "window", themeBootScript());
  return { html, run: () => fn({ documentElement }, localStorage, window) };
}

const ALLOW = serializeConsent(true, new Date("2026-11-16T00:00:00.000Z"));
const DENY = serializeConsent(false, new Date("2026-11-16T00:00:00.000Z"));

describe("theme-core — hàm thuần", () => {
  it.each([
    ["system", true, "dark"],
    ["system", false, "light"],
    ["dark", false, "dark"],
    ["light", true, "light"],
  ] as const)("resolveTheme(%s, hệ điều hành tối=%s) → %s", (pref, systemDark, expected) => {
    expect(resolveTheme(pref, systemDark)).toBe(expected);
  });

  it.each([
    ["dark", "dark"],
    ["light", "light"],
    ["system", "system"],
    [null, "system"],
    ["", "system"],
    ["DARK", "system"],
    ["blue", "system"],
  ] as const)("parseThemePref(%j) → %s", (raw, expected) => {
    expect(parseThemePref(raw)).toBe(expected);
  });

  it("isThemePref chỉ nhận 3 giá trị", () => {
    expect(["light", "dark", "system", "x", 1, null].map(isThemePref)).toEqual([true, true, true, false, false, false]);
  });
});

describe("themeBootScript — script đầu trang", () => {
  it("không phụ thuộc biến ngoài: chuỗi có khóa thật, chạy được bằng new Function", () => {
    const script = themeBootScript();
    expect(script).toContain(JSON.stringify(CONSENT_KEY));
    expect(script).toContain(JSON.stringify(THEME_KEY));
    expect(script).not.toContain(JSON.stringify(LEGACY_THEME_KEY)); // khóa cũ của next-themes không bao giờ được đọc
    expect(() => bootEnv({}, false).run()).not.toThrow();
  });

  it("đã cho phép + ntt.theme=dark (hệ điều hành sáng) → <html class~=dark>, colorScheme=dark", () => {
    const env = bootEnv({ [CONSENT_KEY]: ALLOW, [THEME_KEY]: "dark" }, false);
    env.run();
    expect(env.html.classes.has("dark")).toBe(true);
    expect(env.html.classes.has("light")).toBe(false);
    expect(env.html.colorScheme).toBe("dark");
  });

  it("đã cho phép + ntt.theme=light (hệ điều hành tối) → sáng", () => {
    const env = bootEnv({ [CONSENT_KEY]: ALLOW, [THEME_KEY]: "light" }, true);
    env.run();
    expect(env.html.classes.has("dark")).toBe(false);
    expect(env.html.colorScheme).toBe("light");
  });

  it.each([
    ["chưa quyết", {}],
    ["chỉ thiết yếu", { [CONSENT_KEY]: DENY }],
    ["bản ghi hỏng", { [CONSENT_KEY]: "{rác" }],
    ["bản ghi sai phiên bản", { [CONSENT_KEY]: JSON.stringify({ v: 0, prefs: true, at: "x" }) }],
  ])("%s + ntt.theme=dark, hệ điều hành sáng → KHÔNG dark (im lặng ≠ đồng ý)", (_label, consent) => {
    const env = bootEnv({ ...consent, [THEME_KEY]: "dark", [LEGACY_THEME_KEY]: "dark" }, false);
    env.run();
    expect(env.html.classes.has("dark")).toBe(false);
    expect(env.html.classes.has("light")).toBe(true);
    expect(env.html.colorScheme).toBe("light");
  });

  it("chưa quyết + hệ điều hành tối → tối (theo hệ điều hành như trước)", () => {
    const env = bootEnv({}, true);
    env.run();
    expect(env.html.classes.has("dark")).toBe(true);
    expect(env.html.colorScheme).toBe("dark");
  });

  it("đã cho phép + ntt.theme lạ → theo hệ điều hành", () => {
    const env = bootEnv({ [CONSENT_KEY]: ALLOW, [THEME_KEY]: "blue" }, true);
    env.run();
    expect(env.html.classes.has("dark")).toBe(true);
  });

  it("localStorage ném lỗi → không ném, theo hệ điều hành; class cũ được thay", () => {
    const env = bootEnv("throws", true, ["light"]);
    expect(() => env.run()).not.toThrow();
    expect(env.html.classes.has("dark")).toBe(true);
    expect(env.html.classes.has("light")).toBe(false);
  });
});
