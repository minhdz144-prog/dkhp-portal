import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Canh token màu của giao diện v3 (T7.01) — đọc thẳng `src/app/globals.css`, không render.
 * - Chữ đạt WCAG AA (≥ 4.5:1), đồ họa/viền ô nhập/vòng focus ≥ 3:1 (WCAG 1.4.3 · 1.4.11) ở CẢ sáng lẫn tối.
 * - Chữ trên ô màu học phần (thời khóa biểu) cũng phải đạt — ô TKB dùng `text-muted-foreground`.
 * - "Tách lớp": thẻ (surface) khác nền (background) và có mép viền nhìn thấy.
 */

const ROOT = path.resolve(__dirname, "../..");
const css = readFileSync(path.join(ROOT, "src/app/globals.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const layout = readFileSync(path.join(ROOT, "src/app/layout.tsx"), "utf8");

function block(selector: RegExp): Map<string, string> {
  const match = css.match(selector);
  if (!match) throw new Error(`Không tìm thấy khối ${selector}`);
  const vars = new Map<string, string>();
  for (const [, name, value] of match[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) vars.set(name, value.trim());
  return vars;
}

const MODES = { sáng: block(/:root\s*\{([^}]*)\}/), tối: block(/\.dark\s*\{([^}]*)\}/) } as const;

/** Giải `var(--x)` trong cùng khối; chế độ tối kế thừa :root khi không khai báo lại. */
function hex(mode: keyof typeof MODES, name: string, depth = 0): string {
  const value = MODES[mode].get(name) ?? MODES.sáng.get(name);
  if (!value) throw new Error(`Thiếu token ${name} (${mode})`);
  const ref = value.match(/^var\((--[\w-]+)\)$/);
  if (ref && depth < 5) return hex(mode, ref[1], depth + 1);
  if (!/^#[0-9a-f]{6}$/i.test(value)) throw new Error(`${name} (${mode}) không phải mã #rrggbb: ${value}`);
  return value.toLowerCase();
}

function luminance(color: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(color.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const TEXT_PAIRS: [fg: string, bg: string][] = [
  ["--foreground", "--background"],
  ["--foreground", "--surface"],
  ["--foreground", "--surface-muted"],
  ["--muted-foreground", "--background"],
  ["--muted-foreground", "--surface"],
  ["--muted-foreground", "--surface-muted"],
  ["--primary", "--background"],
  ["--primary", "--surface"],
  ["--primary-foreground", "--primary"],
  ["--primary", "--primary-subtle"], // mục menu đang xem (pill v3)
  ["--secondary-foreground", "--secondary"],
  ["--coral-text", "--surface"],
  ["--coral-text", "--coral-subtle"],
  ["--coral-foreground", "--coral"], // nút coral, nhãn "Mới" (review T7.02)
  ["--success", "--success-subtle"],
  ["--warning", "--warning-subtle"],
  ["--destructive", "--danger-subtle"],
  ["--info", "--info-subtle"],
  // Đảo màu (chữ màu nền trên nền màu chữ) — trước dùng cho dải demo, T7.07 đã gỡ dải nhưng giữ cặp đo
  ["--background", "--foreground"],
  // Dải slide trang chủ (24/11): chữ nằm trên nền teal ĐẶC (ảnh ở nửa phải, mờ dần trước khi tới vùng chữ — E2E đo)
  ["--hero-foreground", "--hero"],
  ["--hero-muted", "--hero"],
];

const COURSES = Array.from({ length: 8 }, (_, i) => `--course-${i + 1}`);

const GRAPHIC_PAIRS: [fg: string, bg: string][] = [
  ["--input", "--surface"],
  ["--ring", "--background"],
  ["--line-1", "--background"],
  ["--line-2", "--background"],
  ["--line-3", "--background"],
  ["--line-4", "--background"],
  ["--hero-foreground", "--hero"], // vòng focus trắng của nút điều khiển slide
];

describe("token màu v3 — tương phản WCAG", () => {
  for (const mode of Object.keys(MODES) as (keyof typeof MODES)[]) {
    describe(`chế độ ${mode}`, () => {
      it.each(TEXT_PAIRS)("chữ %s trên %s ≥ 4.5:1", (fg, bg) => {
        expect(contrast(hex(mode, fg), hex(mode, bg))).toBeGreaterThanOrEqual(4.5);
      });

      // + chữ trạng thái trên ô TKB: "Vừa đăng ký" (success), "Trùng lịch" (destructive) — T7.03
      it.each(COURSES.flatMap((c) => (["--foreground", "--muted-foreground", "--success", "--destructive"] as const).map((fg) => [fg, c] as const)))(
        "chữ %s trên ô học phần %s ≥ 4.5:1",
        (fg, bg) => {
          expect(contrast(hex(mode, fg), hex(mode, bg))).toBeGreaterThanOrEqual(4.5);
        },
      );

      it.each(GRAPHIC_PAIRS)("đồ họa %s trên %s ≥ 3:1", (fg, bg) => {
        expect(contrast(hex(mode, fg), hex(mode, bg))).toBeGreaterThanOrEqual(3);
      });

      it("thẻ tách khỏi nền (surface ≠ background, chênh ≥ 1.04:1)", () => {
        expect(hex(mode, "--surface")).not.toBe(hex(mode, "--background"));
        expect(contrast(hex(mode, "--surface"), hex(mode, "--background"))).toBeGreaterThanOrEqual(1.04);
      });

      it("viền thẻ nhìn thấy trên mặt thẻ (≥ 1.2:1)", () => {
        expect(contrast(hex(mode, "--border"), hex(mode, "--surface"))).toBeGreaterThanOrEqual(1.2);
      });
    });
  }

  it("--rule là bí danh của --border (v3 bỏ đường kẻ báo riêng)", () => {
    expect(MODES.sáng.get("--rule")).toBe("var(--border)");
    expect(MODES.tối.get("--rule") ?? "var(--border)").toBe("var(--border)");
  });
});

describe("chữ v3 — một họ sans", () => {
  it("--font-heading/--font-serif không còn trỏ Newsreader", () => {
    const heading = css.match(/--font-heading\s*:\s*([^;]+);/)?.[1] ?? "";
    const serif = css.match(/--font-serif\s*:\s*([^;]+);/)?.[1] ?? "";
    expect(heading).toContain("--font-be-vietnam");
    expect(heading.toLowerCase()).not.toContain("newsreader");
    expect(serif.toLowerCase()).not.toContain("newsreader");
  });

  it("layout gốc không tải font Newsreader", () => {
    expect(layout).not.toMatch(/Newsreader/);
  });
});

describe("chuyển trang (T7.02) — CSS view transition", () => {
  const reducedBlocks = [...css.matchAll(/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{([\s\S]*?)\n\}/g)].map((m) => m[1]);

  it("lớp phủ ::view-transition không nuốt cú bấm (pointer-events: none)", () => {
    expect(css).toMatch(/::view-transition\s*\{[^}]*pointer-events:\s*none/);
  });

  it("giảm chuyển động tắt cả ::view-transition-* (quy tắc `*` không trúng giả phần tử này)", () => {
    const block = reducedBlocks.find((b) => b.includes("::view-transition-group(*)"));
    expect(block, "thiếu khối reduced-motion cho ::view-transition-*").toBeDefined();
    expect(block).toContain("::view-transition-old(*)");
    expect(block).toContain("::view-transition-new(*)");
    expect(block).toMatch(/animation-duration:\s*0s\s*!important/);
  });

  it("khung được ghim TRÊN nội dung khi chuyển trang (không bị ảnh nội dung cũ đè — checkpoint T7.02)", () => {
    for (const name of ["app-header", "site-header", "bottom-nav"]) {
      expect(css).toMatch(new RegExp(`::view-transition-group\\(${name}\\)[^{]*\\{[^}]*z-index:\\s*100`));
    }
  });

  it("hiệu ứng vào/ra trang ≤ 200 ms", () => {
    const ms = (name: string) => Number(css.match(new RegExp(`${name}:\\s*(\\d+)ms`))?.[1]);
    expect(ms("--vt-exit")).toBeLessThanOrEqual(200);
    expect(ms("--vt-enter")).toBeLessThanOrEqual(200);
  });
});

describe("hàm tương phản (tự kiểm)", () => {
  it("đen/trắng = 21:1, cùng màu = 1:1", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 1);
    expect(contrast("#777777", "#777777")).toBe(1);
  });
});
