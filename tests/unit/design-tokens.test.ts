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
  // v4 (30/11): sidebar máy tính tối — chữ mục menu, nhãn nhóm, mục đang xem
  ["--sidebar-foreground", "--sidebar"],
  ["--sidebar-muted", "--sidebar"],
  ["--sidebar-accent-foreground", "--sidebar-accent"],
  ["--sidebar-foreground", "--sidebar-accent"],
  // v4: dải chào gradient — chữ trên CẢ 2 đầu gradient
  ["--spotlight-foreground", "--spotlight"],
  ["--spotlight-muted", "--spotlight"],
  ["--spotlight-foreground", "--spotlight-2"],
  ["--spotlight-muted", "--spotlight-2"],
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

/** Màu `top` phủ với độ đục `alpha` lên `bottom` (trộn trong sRGB như trình duyệt vẽ lớp bán trong suốt). */
function blend(top: string, bottom: string, alpha: number): string {
  const ch = (c: string, i: number) => parseInt(c.slice(i, i + 2), 16);
  return `#${[1, 3, 5]
    .map((i) => Math.round(alpha * ch(top, i) + (1 - alpha) * ch(bottom, i)))
    .map((v) => v.toString(16).padStart(2, "0"))
    .join("")}`;
}

/**
 * v4 — LỚP CHỒNG (red team #3, Gđ 15): test màu phẳng không thấy chữ nằm trên lớp bán trong suốt. Đo trường hợp XẤU NHẤT:
 * - header kính mờ (`bg-background/85`) khi đang cuộn qua dải chào → nền = 85% background + 15% spotlight-2;
 * - chữ phụ ô số liệu dải chào = spotlight (đầu SÁNG của gradient) + quầng `spotlight-glow` (độ đục tối đa ở tâm) + ô trắng 10%.
 * Độ đục khai ở đây PHẢI khớp lớp trong component (quét tĩnh bên dưới).
 */
const HEADER_ALPHA = 0.85;
const GLOW_MAX_ALPHA = 0.25;
const STAT_WHITE_ALPHA = 0.1;
const areaHero = readFileSync(path.join(ROOT, "src/components/features/shell/area-hero.tsx"), "utf8");
const appShell = readFileSync(path.join(ROOT, "src/components/features/shell/app-shell.tsx"), "utf8");

/** Token của lớp phạm vi `.inverse` (vùng nền tối: sidebar, Sheet menu, dải chào) — giống nhau ở 2 chế độ. */
const INVERSE = block(/\.inverse\s*\{([^}]*)\}/);
const inv = (name: string) => {
  const value = INVERSE.get(name);
  if (!value || !/^#[0-9a-f]{6}$/i.test(value)) throw new Error(`.inverse thiếu ${name} dạng #rrggbb: ${value}`);
  return value.toLowerCase();
};

describe("v4 — chữ trên lớp chồng + vùng tối `.inverse`", () => {
  for (const mode of Object.keys(MODES) as (keyof typeof MODES)[]) {
    describe(`chế độ ${mode}`, () => {
      const headerBg = () => blend(hex(mode, "--background"), hex(mode, "--spotlight-2"), HEADER_ALPHA);
      it.each(["--foreground", "--muted-foreground"])("header kính mờ trên dải chào: chữ %s ≥ 4.5:1", (fg) => {
        expect(contrast(hex(mode, fg), headerBg())).toBeGreaterThanOrEqual(4.5);
      });

      const statBg = () => blend("#ffffff", blend(hex(mode, "--spotlight-glow"), hex(mode, "--spotlight"), GLOW_MAX_ALPHA), STAT_WHITE_ALPHA);
      it.each(["--spotlight-foreground", "--spotlight-muted"])("ô số liệu dải chào (quầng + trắng 10%): chữ %s ≥ 4.5:1", (fg) => {
        expect(contrast(hex(mode, fg), statBg())).toBeGreaterThanOrEqual(4.5);
      });

      it("vòng focus vùng tối: --sidebar-ring trên --sidebar ≥ 3:1", () => {
        expect(contrast(hex(mode, "--sidebar-ring"), hex(mode, "--sidebar"))).toBeGreaterThanOrEqual(3);
      });

      const darkSurfaces = ["--sidebar", "--spotlight", "--spotlight-2"];
      it.each(darkSurfaces.flatMap((bg) => ["--foreground", "--muted-foreground"].map((fg) => [fg, bg] as const)))(
        ".inverse chữ %s trên %s ≥ 4.5:1",
        (fg, bg) => {
          expect(contrast(inv(fg), hex(mode, bg))).toBeGreaterThanOrEqual(4.5);
        },
      );
      it.each(darkSurfaces)(".inverse vòng focus --ring trên %s ≥ 3:1", (bg) => {
        expect(contrast(inv("--ring"), hex(mode, bg))).toBeGreaterThanOrEqual(3);
      });
      it.each(darkSurfaces.flatMap((bg) => ["--line-1", "--line-2", "--line-3", "--line-4"].map((fg) => [fg, bg] as const)))(
        ".inverse màu tuyến %s trên %s ≥ 3:1 (tuyến – ga ở trang đăng nhập)",
        (fg, bg) => {
          expect(contrast(inv(fg), hex(mode, bg))).toBeGreaterThanOrEqual(3);
        },
      );
      it(".inverse chữ --accent-foreground trên --accent (rê chuột nút trong vùng tối) ≥ 4.5:1", () => {
        expect(contrast(inv("--accent-foreground"), inv("--accent"))).toBeGreaterThanOrEqual(4.5);
      });
      it(".inverse --popover-foreground trên --popover ≥ 4.5:1", () => {
        expect(contrast(inv("--popover-foreground"), inv("--popover"))).toBeGreaterThanOrEqual(4.5);
      });
      it(".inverse viền --border nhìn thấy trên --sidebar (≥ 1.2:1)", () => {
        expect(contrast(inv("--border"), hex(mode, "--sidebar"))).toBeGreaterThanOrEqual(1.2);
      });
    });
  }

  it("--spotlight-glow giống nhau ở 2 chế độ (dải chào luôn tối — không đổi tương phản theo chế độ)", () => {
    expect(MODES.tối.get("--spotlight-glow") ?? MODES.sáng.get("--spotlight-glow")).toBe(MODES.sáng.get("--spotlight-glow"));
  });

  it("component khớp độ đục đã đo: header ≥ 85%, quầng ≤ 25%, ô số liệu trắng 10% không blur", () => {
    const headerTag = appShell.match(/<header[\s\S]*?className="([^"]+)"/)?.[1] ?? "";
    const headerAlpha = Number(headerTag.match(/\bbg-background\/(\d+)/)?.[1] ?? 100);
    expect(headerAlpha, "header khu vực: bg-background/NN").toBeGreaterThanOrEqual(HEADER_ALPHA * 100);
    const glows = [...areaHero.matchAll(/bg-spotlight-glow\/(\d+)/g)].map((m) => Number(m[1]));
    expect(glows.length, "dải chào phải dùng quầng bg-spotlight-glow/NN").toBeGreaterThan(0);
    for (const g of glows) expect(g).toBeLessThanOrEqual(GLOW_MAX_ALPHA * 100);
    // chỉ xét chuỗi lớp (className) — chú thích trong mã được phép nhắc tên lớp
    const heroClasses = [...areaHero.matchAll(/className="([^"]+)"/g)].map((m) => m[1]);
    expect(heroClasses.some((c) => /\bbg-(coral|primary|white)\/\d+\b/.test(c) && /\bblur-/.test(c)), "quầng chỉ dùng token spotlight-glow (không coral/primary đổi theo chế độ)").toBe(false);
    expect(heroClasses.some((c) => /\bbg-white\/10\b/.test(c))).toBe(true);
    expect(heroClasses.some((c) => /\bbg-white\/(1[1-9]|[2-9]\d)\b/.test(c)), "ô trắng đục hơn 10%").toBe(false);
    expect(heroClasses.some((c) => /backdrop-blur/.test(c)), "ô số liệu không backdrop-blur (red team #11)").toBe(false);
    expect(heroClasses.some((c) => /(^|\s)inverse(\s|$)/.test(c)), "dải chào là vùng tối → lớp .inverse").toBe(true);
  });

  it("viền thẻ dùng --border ĐẶC (border/70 chỉ 1,18:1 — red team #15)", () => {
    for (const file of ["src/components/features/shell/area-overview.tsx", "src/components/ui/card.tsx", "src/components/ui/table.tsx"]) {
      const src = readFileSync(path.join(ROOT, file), "utf8");
      expect(src, file).not.toMatch(/\bborder-border\/\d+/);
    }
  });
});

describe("hàm tương phản (tự kiểm)", () => {
  it("đen/trắng = 21:1, cùng màu = 1:1", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 1);
    expect(contrast("#777777", "#777777")).toBe(1);
  });

  it("blend: trắng 50% trên đen = #808080; độ đục 1 = màu trên", () => {
    expect(blend("#ffffff", "#000000", 0.5)).toBe("#808080");
    expect(blend("#123456", "#abcdef", 1)).toBe("#123456");
  });
});
