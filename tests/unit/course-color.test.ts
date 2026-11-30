import { describe, expect, it } from "vitest";
import { COURSE_COLOR_CLASSES, courseColorClass, courseColorIndex } from "@/lib/course-color";
import curriculum from "../../data/ntt/curriculum-7480103.json";

describe("màu học phần trên thời khóa biểu", () => {
  it("ổn định: cùng mã → cùng màu", () => {
    expect(courseColorClass("IT2101")).toBe(courseColorClass("IT2101"));
  });

  it("luôn nằm trong 8 màu", () => {
    for (const code of ["", "A", "SE4999", "x".repeat(200)]) {
      const i = courseColorIndex(code);
      expect(i).toBeGreaterThanOrEqual(0);
      expect(i).toBeLessThan(COURSE_COLOR_CLASSES.length);
    }
  });

  it("phân bố đủ rộng với mã học phần thật của CTĐT (dùng ≥ 6/8 màu)", () => {
    const codes = curriculum.semesters.flatMap((s) => s.courses.map((c) => c.code));
    const used = new Set(codes.map(courseColorIndex));
    expect(used.size).toBeGreaterThanOrEqual(6);
  });
});
