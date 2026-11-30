import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { beaconOf, canonicalJson, commitmentOf, receiptOf, seedOf, tokenOf, wishCanonical, type Prefs, type WishCourse } from "@/lib/preference/canonical";

/** Bộ vector DÙNG CHUNG sinh từ Python (`backend/tests/allocation/test_lottery.py`, `REGEN_VECTORS=1`) — TS phải ra ĐÚNG từng ký tự. */
type Vector = {
  periodId: string;
  secret: string;
  commitment: string;
  priority: "none" | "cohort";
  randomness: string;
  wishes: { cohort: number; nonce: string; courses: WishCourse[]; prefs: Prefs; wishCanonical: string; receipt: string }[];
  receipts: string[];
  beacon: string;
  seed: string;
  order: { position: number; receipt: string; tier: number; token: string }[];
};
const VECTORS = JSON.parse(readFileSync("backend/tests/fixtures/allocation/lottery-vectors.json", "utf8")) as { version: string; cases: Vector[] };

describe("JSON chuẩn hóa + băm TS ≡ Python", () => {
  it("JSON chuẩn hóa: khóa sắp, gọn, giữ chữ Unicode (cùng ca với test Python)", () => {
    expect(canonicalJson({ b: [1, { z: null, a: true }], a: "Đợt" })).toBe('{"a":"Đợt","b":[1,{"a":true,"z":null}]}');
    expect(() => canonicalJson(Number.NaN)).toThrow();
  });

  it("có ≥ 6 bộ vector, kể cả ca tắt số công cộng", () => {
    expect(VECTORS.version).toBe("NTT-NV/1");
    expect(VECTORS.cases.length).toBeGreaterThanOrEqual(6);
    expect(VECTORS.cases.some((c) => c.randomness === "")).toBe(true);
  });

  it.each(VECTORS.cases.map((c, i) => [i, c] as const))("vector %i: nguyện vọng · biên nhận · cam kết · dấu vân tay · khóa · mã lượt · thứ tự", async (_i, c) => {
    expect(await commitmentOf(c.secret)).toBe(c.commitment);
    for (const w of c.wishes) {
      expect(wishCanonical(w.courses, w.prefs)).toBe(w.wishCanonical);
      expect(await receiptOf(w.nonce, c.periodId, c.commitment, w.wishCanonical)).toBe(w.receipt);
    }
    expect(await beaconOf(c.wishes.map((w) => w.receipt))).toBe(c.beacon);
    expect(await seedOf(c.secret, c.beacon, c.randomness)).toBe(c.seed);
    for (const o of c.order) expect(await tokenOf(c.seed, o.receipt)).toBe(o.token);
    const sorted = [...c.order].sort((a, b) => a.tier - b.tier || (a.token < b.token ? -1 : 1));
    expect(sorted.map((o) => o.position)).toEqual(c.order.map((o) => o.position));
  });

  it("lớp chấp nhận là TẬP: sắp + bỏ trùng; thứ tự HỌC PHẦN giữ nguyên", () => {
    const prefs: Prefs = { avoidEarly: false, avoidEvening: false, compactDays: false, freeDay: null, minimizeGaps: false };
    const a = wishCanonical([{ courseId: "c2", sectionIds: ["s2", "s1", "s2"] }, { courseId: "c1", sectionIds: [] }], prefs);
    expect(a).toBe('{"courses":[{"courseId":"c2","sectionIds":["s1","s2"]},{"courseId":"c1","sectionIds":[]}],"prefs":{"avoidEarly":false,"avoidEvening":false,"compactDays":false,"freeDay":null,"minimizeGaps":false}}');
  });
});
