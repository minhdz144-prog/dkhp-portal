import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Hiệu ứng v4 (Gđ 15, red team #2 · #9 · #10 · #11) — đọc thẳng `src/app/globals.css`, không render.
 * Phương án A (Minh chọn 30/11): hiệu ứng trang trí HỮU HẠN, tổng ≤ 5 s rồi dừng (WCAG 2.2.2 "Pause, Stop, Hide" mức A
 * chỉ miễn cho chuyển động tự dừng trong 5 s); chỉ `transform`/`opacity` (không xô bố cục); "giảm chuyển động" tắt hẳn
 * cả độ trễ; `.fx-ping` khi dừng phải VÔ HÌNH (không thành chấm đặc làm ga "đang ở" giống "đã qua").
 */

const ROOT = path.resolve(__dirname, "../..");
const FX_CSS = readFileSync(path.join(ROOT, "src/app/globals.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** Các quy tắc phẳng `selector { khai báo }` (bỏ qua bọc @layer/@media — chỉ lấy khối không chứa khối con). */
function rules(css: string): { selector: string; body: string }[] {
  const out: { selector: string; body: string }[] = [];
  for (const m of css.matchAll(/([^{};]+)\{([^{}]*)\}/g)) out.push({ selector: m[1].trim(), body: m[2] });
  return out;
}

/** Thân các khối `@keyframes <tên>` (gồm cả khung con). */
function keyframes(css: string): Map<string, string> {
  const map = new Map<string, string>();
  const re = /@keyframes\s+([\w-]+)\s*\{/g;
  for (let m = re.exec(css); m; m = re.exec(css)) {
    let depth = 1;
    let i = re.lastIndex;
    for (; i < css.length && depth > 0; i++) depth += css[i] === "{" ? 1 : css[i] === "}" ? -1 : 0;
    map.set(m[1], css.slice(re.lastIndex, i - 1));
  }
  return map;
}

/** Khối `@media (prefers-reduced-motion: reduce) { … }` (mọi khối, gồm khối lồng trong @layer). */
function reducedMotionBlocks(css: string): string[] {
  const out: string[] = [];
  const re = /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{/g;
  for (let m = re.exec(css); m; m = re.exec(css)) {
    let depth = 1;
    let i = re.lastIndex;
    for (; i < css.length && depth > 0; i++) depth += css[i] === "{" ? 1 : css[i] === "}" ? -1 : 0;
    out.push(css.slice(re.lastIndex, i - 1));
  }
  return out;
}

const seconds = (t: string) => (t.endsWith("ms") ? parseFloat(t) / 1000 : parseFloat(t));

/** Tổng thời gian 1 khai báo `animation:` (rút gọn) = độ trễ + thời lượng × số lần. `infinite` → Infinity. */
function animationTotal(shorthand: string, extraDelay = 0): number {
  return Math.max(
    0,
    ...shorthand.split(/,(?![^(]*\))/).map((one) => {
      const times = [...one.matchAll(/(?<![\w-])(\d*\.?\d+)(ms|s)(?![\w-])/g)].map((m) => seconds(m[1] + m[2]));
      const duration = times[0] ?? 0;
      const delay = (times[1] ?? 0) + extraDelay;
      if (/\binfinite\b/.test(one)) return Infinity;
      const count = one.replace(/cubic-bezier\([^)]*\)|steps\([^)]*\)/g, "").match(/(?<![\w.-])(\d+(?:\.\d+)?)(?![\w.%-])/);
      return delay + duration * (count ? Number(count[1]) : 1);
    }),
  );
}

const FX_SELECTOR = /\.(fx-[\w-]+|stagger)\b/;

describe("hiệu ứng v4 — hữu hạn, chỉ transform/opacity (WCAG 2.2.2)", () => {
  it("(a) keyframes fx-*/v4-* chỉ đổi transform/opacity", () => {
    const frames = [...keyframes(FX_CSS)].filter(([name]) => /^(fx|v4)-/.test(name));
    expect(frames.length, "không tìm thấy keyframes fx-/v4-").toBeGreaterThanOrEqual(4);
    for (const [name, body] of frames) {
      const props = [...body.matchAll(/([\w-]+)\s*:/g)].map((m) => m[1]);
      for (const p of props) expect(["transform", "opacity"], `@keyframes ${name} đổi "${p}"`).toContain(p);
    }
  });

  it("(b) lớp fx-*/.stagger không `infinite`, tổng độ trễ + thời lượng × số lần ≤ 5 s", () => {
    const fx = rules(FX_CSS).filter((r) => FX_SELECTOR.test(r.selector));
    const animated = fx.filter((r) => /(^|;|\s)animation\s*:/.test(r.body));
    expect(animated.length, "không tìm thấy lớp hiệu ứng nào").toBeGreaterThanOrEqual(5);
    // độ trễ lớn nhất khai riêng (`.stagger > :nth-child(n)`) cộng vào thời lượng của lớp gốc cùng họ
    const extraDelay = Math.max(0, ...fx.flatMap((r) => [...r.body.matchAll(/animation-delay\s*:\s*([\d.]+m?s)/g)].map((m) => seconds(m[1]))));
    for (const r of animated) {
      expect(r.body, `${r.selector} có "infinite"`).not.toMatch(/\binfinite\b/);
      const shorthand = r.body.match(/(?:^|;|\s)animation\s*:\s*([^;]+)/)![1];
      const total = animationTotal(shorthand, r.selector.includes("stagger") ? extraDelay : 0);
      expect(total, `${r.selector}: ${shorthand} = ${total} s`).toBeLessThanOrEqual(5);
    }
  });

  it("(c) giảm chuyển động: `*` tắt thời lượng + ĐỘ TRỄ + transition; .fx-ping biến mất", () => {
    const blocks = reducedMotionBlocks(FX_CSS);
    const star = blocks.find((b) => /\*\s*,\s*\*::before\s*,\s*\*::after/.test(b));
    expect(star, "thiếu khối reduced-motion cho `*, *::before, *::after`").toBeDefined();
    expect(star).toMatch(/animation-duration\s*:\s*0\.01ms\s*!important/);
    expect(star).toMatch(/animation-delay\s*:\s*0s\s*!important/);
    expect(star).toMatch(/transition-duration\s*:\s*0\.01ms\s*!important/);
    const hidesPing = blocks.some((b) => rules(b).some((r) => /\.fx-ping\b/.test(r.selector) && /display\s*:\s*none/.test(r.body)));
    expect(hidesPing, ".fx-ping phải display:none khi giảm chuyển động").toBe(true);
  });

  it("(d) .fx-ping gốc trong suốt (dừng rồi thì không thành chấm đặc)", () => {
    const base = rules(FX_CSS).find((r) => r.selector === ".fx-ping");
    expect(base, "thiếu quy tắc .fx-ping").toBeDefined();
    expect(base!.body).toMatch(/(^|;|\s)opacity\s*:\s*0\s*(;|$)/);
  });

  it("(b2) không lách bằng khai báo dài hay lớp Tailwind tùy ý (review Gđ 15 #7)", () => {
    for (const r of rules(FX_CSS).filter((x) => FX_SELECTOR.test(x.selector))) {
      expect(r.body, `${r.selector}: animation-iteration-count vô hạn`).not.toMatch(/animation-iteration-count\s*:\s*infinite/);
    }
    const tsx = readdirSync(path.join(ROOT, "src"), { recursive: true, encoding: "utf8" })
      .filter((p) => p.endsWith(".tsx"))
      .map((p) => [p, readFileSync(path.join(ROOT, "src", p), "utf8")] as const);
    expect(tsx.length).toBeGreaterThan(50);
    for (const [file, src] of tsx) {
      // họ hiệu ứng v4 chỉ khai trong globals.css (đã đo ở trên) — không nhân bản bằng animate-[…] / [animation:…] trong component
      expect(src, file).not.toMatch(/animate-\[(fx|v4)-|\[animation:[^\]]*(fx|v4)-|animation(Name)?\s*:\s*["'`](fx|v4)-/);
    }
  });

  it("(e) không nền `background-attachment: fixed` (vẽ lại cả trang khi cuộn)", () => {
    expect(/background-attachment\s*:\s*fixed/.test(FX_CSS), "còn background-attachment: fixed").toBe(false);
  });
});

describe("hàm đo (tự kiểm)", () => {
  it("animationTotal: độ trễ + thời lượng × số lần; infinite = ∞", () => {
    expect(animationTotal("fx-fill 1.1s cubic-bezier(0.22, 1, 0.36, 1) 0.3s both")).toBeCloseTo(1.4);
    expect(animationTotal("fx-ping 2.2s cubic-bezier(0, 0, 0.2, 1) 2")).toBeCloseTo(4.4);
    expect(animationTotal("v4-rise 420ms ease both", 0.24)).toBeCloseTo(0.66);
    expect(animationTotal("fx-float 14s ease-in-out infinite")).toBe(Infinity);
    expect(animationTotal("a 1s, b 2s 1s 2")).toBe(5);
  });
});
