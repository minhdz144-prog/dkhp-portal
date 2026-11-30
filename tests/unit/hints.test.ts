import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GUIDE_CONTENT } from "@/lib/guide";
import { HINT_SETS, waitForValue } from "@/lib/guide/hints";
import { HINT_SCREENS } from "@/lib/guide/hints-storage";

/** GỢI Ý LẦN ĐẦU (T8.04): nội dung ↔ mã nguồn (`data-guide`) + hàm chờ phần tử đích. */

const FORBIDDEN = [/\bdemo\b/i, /Lộ Trình/, /LoTrinh/i, /ntt\.edu\.vn/i];

function sourceFiles(dir: string): string[] {
  return (fs.readdirSync(dir, { recursive: true }) as string[]).filter((f) => f.endsWith(".tsx")).map((f) => path.join(dir, f));
}
const SOURCE = sourceFiles(path.join(process.cwd(), "src"))
  .map((f) => fs.readFileSync(f, "utf8"))
  .join("\n");

describe("HINT_SETS", () => {
  it("đủ 4 màn, mỗi màn 2–3 bước, đích không trùng, đúng dạng <màn>.<bước>", () => {
    expect(Object.keys(HINT_SETS).sort()).toEqual([...HINT_SCREENS].sort());
    for (const steps of Object.values(HINT_SETS)) {
      expect(steps.length).toBeGreaterThanOrEqual(2);
      expect(steps.length).toBeLessThanOrEqual(3);
      expect(new Set(steps.map((s) => s.target)).size).toBe(steps.length);
      for (const s of steps) expect(s.target).toMatch(/^[a-z-]+\.[a-z-]+$/);
    }
  });

  it.each(Object.values(HINT_SETS).flat().map((s) => [s.target]))('đích "%s" có data-guide trong mã nguồn', (target) => {
    expect(SOURCE).toContain(`data-guide="${target}"`);
  });

  it("Xem video trỏ tới chức năng có thật trên /huong-dan; không chữ cấm", () => {
    const ids = new Set(GUIDE_CONTENT.map((g) => g.id));
    const steps = Object.values(HINT_SETS).flat();
    for (const s of steps) if (s.videoId) expect(ids.has(s.videoId)).toBe(true);
    const texts = steps.flatMap((s) => [s.title, s.text]);
    expect(texts.filter((t) => FORBIDDEN.some((re) => re.test(t)))).toEqual([]);
  });
});

describe("waitForValue (chờ phần tử đích, có hạn)", () => {
  afterEach(() => vi.useRealTimers());

  const fakeSource = () => {
    const listeners = new Set<() => void>();
    return {
      subscribe: (cb: () => void) => (listeners.add(cb), () => listeners.delete(cb)),
      emit: () => listeners.forEach((l) => l()),
      size: () => listeners.size,
    };
  };

  it("có ngay → trả ngay, không đăng ký theo dõi", async () => {
    const src = fakeSource();
    await expect(waitForValue(() => 1, src.subscribe, 5000)).resolves.toBe(1);
    expect(src.size()).toBe(0);
  });

  it("xuất hiện sau (nội dung stream) → trả giá trị, hủy theo dõi", async () => {
    vi.useFakeTimers();
    const src = fakeSource();
    let value: string | null = null;
    const p = waitForValue(() => value, src.subscribe, 5000);
    src.emit(); // chưa có
    value = "nút";
    src.emit();
    await expect(p).resolves.toBe("nút");
    expect(src.size()).toBe(0);
  });

  it("quá hạn → null, hủy theo dõi", async () => {
    vi.useFakeTimers();
    const src = fakeSource();
    const p = waitForValue(() => null, src.subscribe, 5000);
    vi.advanceTimersByTime(5001);
    await expect(p).resolves.toBeNull();
    expect(src.size()).toBe(0);
  });

  it("hủy bằng signal (rời trang / Activity ẩn) → null ngay, gỡ theo dõi", async () => {
    vi.useFakeTimers();
    const src = fakeSource();
    const controller = new AbortController();
    const p = waitForValue(() => null, src.subscribe, 5000, controller.signal);
    expect(src.size()).toBe(1);
    controller.abort();
    await expect(p).resolves.toBeNull();
    expect(src.size()).toBe(0);
    const already = new AbortController();
    already.abort();
    await expect(waitForValue(() => 1, src.subscribe, 5000, already.signal)).resolves.toBeNull();
  });

  it("báo thay đổi ngay trong lúc đăng ký → không lỗi, vẫn trả giá trị", async () => {
    let n = 0;
    const check = () => (n++ > 0 ? "có" : null);
    await expect(waitForValue(check, (cb) => (cb(), () => {}), 5000)).resolves.toBe("có");
  });
});
