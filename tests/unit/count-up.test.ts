import { describe, expect, it } from "vitest";
import { countUpValue } from "@/lib/count-up";

/** Số đếm động ở 3 thẻ "Tra cứu" của trang chủ (T8.03). */
describe("countUpValue", () => {
  it("p = 0 → 0; p = 1 → đúng đích", () => {
    expect(countUpValue(0, 76)).toBe(0);
    expect(countUpValue(1, 76)).toBe(76);
  });

  it("tăng đơn điệu, luôn là số nguyên trong [0, đích]", () => {
    let prev = -1;
    for (let i = 0; i <= 100; i++) {
      const v = countUpValue(i / 100, 76);
      expect(Number.isInteger(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(prev);
      expect(v).toBeLessThanOrEqual(76);
      prev = v;
    }
  });

  it("chậm dần về cuối (easeOutCubic): nửa thời gian đã qua > nửa đích", () => {
    expect(countUpValue(0.5, 100)).toBeGreaterThan(50);
  });

  it("kẹp tiến độ ngoài [0, 1] và giá trị lạ", () => {
    expect(countUpValue(-0.5, 24)).toBe(0);
    expect(countUpValue(3, 24)).toBe(24);
    expect(countUpValue(Number.NaN, 24)).toBe(24); // lạ → hiện số thật, không bao giờ kẹt ở 0
  });

  it("đích 0 → luôn 0", () => {
    expect(countUpValue(0.3, 0)).toBe(0);
    expect(countUpValue(1, 0)).toBe(0);
  });
});
