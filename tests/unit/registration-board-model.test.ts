import { describe, expect, it } from "vitest";
import { buildTimetable, creditSummary } from "@/components/features/registration/board-model";
import type { RuleViolation } from "@/server/rules";
import type { BoardCourse, BoardSection } from "@/server/services/registration-board.service";

/** Phần tính toán thuần của màn hình đăng ký (T7.03) — tách từ registration-board.tsx, hành vi phải giữ nguyên. */

const section = (id: string, courseId: string, dayOfWeek: number, startPeriod: number, extra: Partial<BoardSection> = {}): BoardSection => ({
  id,
  code: id.toUpperCase(),
  courseId,
  lecturerName: null,
  capacity: 40,
  enrolledCount: 10,
  status: "open",
  waitingCount: 0,
  schedule: [{ dayOfWeek, startPeriod, endPeriod: startPeriod + 2, weeks: [1, 2, 3], room: "A.101" }],
  ...extra,
});
const course = (id: string, code: string, credits: number, sections: BoardSection[]): BoardCourse => ({
  id,
  code,
  name: `Học phần ${code}`,
  credits,
  inPlan: true,
  type: "bat-buoc",
  bestScore: null,
  prerequisites: [],
  sections,
});

// 2 học phần × 2 lớp; a1 và b1 cùng Thứ 2 tiết 1–3 (trùng giờ)
const a1 = section("a1", "A", 2, 1);
const a2 = section("a2", "A", 4, 1);
const b1 = section("b1", "B", 2, 1);
const b2 = section("b2", "B", 3, 7, {
  schedule: [
    { dayOfWeek: 3, startPeriod: 7, endPeriod: 9, weeks: [1], room: "" },
    { dayOfWeek: 5, startPeriod: 1, endPeriod: 3, weeks: [1], room: "B.2" },
  ],
});
const courseById = new Map([
  ["A", course("A", "IT1001", 3, [a1, a2])],
  ["B", course("B", "IT2002", 4, [b1, b2])],
]);
const conflict: RuleViolation[] = [{ code: "SCHEDULE_CONFLICT", message: "Trùng lịch" }];
const none = new Set<string>();

describe("buildTimetable — thời khóa biểu xem trước", () => {
  it("đã đăng ký → enrolled; đang chọn → planned; mỗi buổi 1 ô với key ổn định", () => {
    const items = buildTimetable({ enrolled: [a1], planned: [b2], plannedViolations: new Map(), justEnrolled: none, courseById });
    expect(items.map((i) => [i.key, i.tone])).toEqual([
      ["a1-0", "enrolled"],
      ["b2-0", "planned"],
      ["b2-1", "planned"],
    ]);
    expect(items[0]).toMatchObject({ courseCode: "IT1001", title: "Học phần IT1001", subtitle: "A1 · A.101", dayOfWeek: 2, startPeriod: 1, endPeriod: 3 });
    expect(items[1].subtitle).toBe("B2"); // phòng rỗng → không thừa " · "
  });

  it("đang chọn mà vi phạm trùng lịch → conflict (vi phạm khác không đổi màu)", () => {
    const items = buildTimetable({
      enrolled: [a1],
      planned: [b1, a2],
      plannedViolations: new Map([
        ["b1", conflict],
        ["a2", [{ code: "PREREQUISITE_NOT_MET", message: "x" }]],
      ]),
      justEnrolled: none,
      courseById,
    });
    expect(items.map((i) => [i.key, i.tone])).toEqual([
      ["a1-0", "enrolled"],
      ["b1-0", "conflict"],
      ["a2-0", "planned"],
    ]);
  });

  it("lớp VỪA đăng ký thành công được đánh dấu highlight (chỉ lớp đó)", () => {
    const items = buildTimetable({ enrolled: [a1, b2], planned: [], plannedViolations: new Map(), justEnrolled: new Set(["b2"]), courseById });
    expect(items.filter((i) => i.highlight).map((i) => i.key)).toEqual(["b2-0", "b2-1"]);
    expect(items.find((i) => i.key === "a1-0")).not.toHaveProperty("highlight");
  });

  it("không có lớp → rỗng", () => {
    expect(buildTimetable({ enrolled: [], planned: [], plannedViolations: new Map(), justEnrolled: none, courseById })).toEqual([]);
  });
});

describe("creditSummary — tổng tín chỉ so với giới hạn", () => {
  const limits = { minCredits: 5, maxCredits: 7 };

  it("cộng đã đăng ký + đang chọn", () => {
    expect(creditSummary({ enrolled: [a1], planned: [b2], limits, courseById })).toEqual({ enrolledCredits: 3, plannedCredits: 4, total: 7, overMax: false, belowMin: false });
  });

  it("vượt tối đa (chặn) và dưới tối thiểu (chỉ cảnh báo) — đúng biên", () => {
    expect(creditSummary({ enrolled: [a1, b1], planned: [a2], limits, courseById })).toMatchObject({ total: 10, overMax: true });
    expect(creditSummary({ enrolled: [a1], planned: [], limits, courseById })).toMatchObject({ total: 3, belowMin: true, overMax: false });
    expect(creditSummary({ enrolled: [b1], planned: [a1], limits: { minCredits: 7, maxCredits: 7 }, courseById })).toMatchObject({ total: 7, belowMin: false, overMax: false });
  });

  it("chưa có lớp nào → 0, dưới tối thiểu", () => {
    expect(creditSummary({ enrolled: [], planned: [], limits, courseById })).toEqual({ enrolledCredits: 0, plannedCredits: 0, total: 0, overMax: false, belowMin: true });
  });
});
