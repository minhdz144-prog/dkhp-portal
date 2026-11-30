import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { allocationResultsQuerySchema, dryRunInputSchema, preferencePeriodInputSchema } from "@/validations/preference-period";

const id = (n: number) => n.toString(16).padStart(24, "0");
const ok = {
  semesterId: id(1),
  name: "Đợt nguyện vọng HK2",
  openAt: "2026-12-01T08:00",
  closeAt: "2026-12-03T17:00",
  targetCohorts: [2024],
  targetMajorIds: [id(2)],
  priority: "cohort" as const,
  maxCourses: 10,
};

describe("Zod đợt nguyện vọng ≡ Pydantic PreferencePeriodInput", () => {
  it("hợp lệ; đóng ≤ mở → lỗi ở ô Đóng; số HP 1–10; ưu tiên none|cohort; trường lạ bị từ chối", () => {
    expect(preferencePeriodInputSchema.safeParse(ok).success).toBe(true);
    const same = preferencePeriodInputSchema.safeParse({ ...ok, closeAt: ok.openAt });
    expect(same.success).toBe(false);
    expect(same.error?.issues[0]?.path).toEqual(["closeAt"]);
    for (const maxCourses of [0, 11, 2.5, Number.NaN]) expect(preferencePeriodInputSchema.safeParse({ ...ok, maxCourses }).success).toBe(false);
    expect(preferencePeriodInputSchema.safeParse({ ...ok, priority: "random" }).success).toBe(false);
    expect(preferencePeriodInputSchema.safeParse({ ...ok, extra: 1 }).success).toBe(false);
    expect(preferencePeriodInputSchema.safeParse({ ...ok, name: "ab" }).success).toBe(false);
  });

  it("cùng giới hạn với Pydantic (đọc mã nguồn backend)", () => {
    const py = readFileSync("backend/app/schemas/preference.py", "utf8");
    expect(py).toMatch(/priority: Literal\["none", "cohort"\]/);
    expect(py).toMatch(/maxCourses: Annotated\[int, Field\(ge=1, le=MAX_COURSES\)\]/);
    expect(py).toMatch(/runs: Annotated\[int, Field\(ge=1, le=20\)\]/);
    expect(dryRunInputSchema.safeParse({ runs: 20 }).success).toBe(true);
    expect(dryRunInputSchema.safeParse({ runs: 21 }).success).toBe(false);
  });

  it("truy vấn bảng kết quả: tham số rác về mặc định (không lỗi trang)", () => {
    expect(allocationResultsQuerySchema.parse({ page: "x", q: "abc", outcome: "evil" })).toEqual({ page: 1, q: "", outcome: "" });
    expect(allocationResultsQuerySchema.parse({ page: "3", q: "2451", outcome: "failed" })).toEqual({ page: 3, q: "2451", outcome: "failed" });
  });
});
