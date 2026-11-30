import { describe, expect, it } from "vitest";
import { cn } from "@/lib/utils";

// Test "khói" — xác nhận Vitest chạy được và alias "@/" hoạt động.
// Sẽ được thay bằng test luật đăng ký học phần ở Tuần 2.
describe("hạ tầng kiểm thử", () => {
  it("gộp class Tailwind, lớp sau ghi đè lớp trước", () => {
    expect(cn("px-2 py-1", "px-4")).toBe("py-1 px-4");
  });
});
