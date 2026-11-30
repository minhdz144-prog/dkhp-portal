import { describe, expect, it } from "vitest";
import { classSectionInputSchema, parseWeeks } from "@/validations/class-section";

const id = "a".repeat(24);
const valid = {
  semesterId: id,
  courseId: id,
  code: "it2101-02",
  lecturerId: null,
  capacity: 40,
  schedule: [{ dayOfWeek: 2, startPeriod: 1, endPeriod: 3, weeks: "1-15", room: "A.301" }],
};

describe("parseWeeks — nhập tuần học", () => {
  it("khoảng, danh sách, kết hợp, gạch ngang dài", () => {
    expect(parseWeeks("1-3")).toEqual([1, 2, 3]);
    expect(parseWeeks("1,3, 5")).toEqual([1, 3, 5]);
    expect(parseWeeks("1-2, 5 – 6")).toEqual([1, 2, 5, 6]);
  });
  it("bỏ trùng, sắp xếp", () => {
    expect(parseWeeks("3, 1-3")).toEqual([1, 2, 3]);
  });
  it("sai: rỗng, chữ, ngược, vượt 25, tuần 0", () => {
    for (const bad of ["", "abc", "5-1", "1-26", "0-3", "1-"]) expect(parseWeeks(bad)).toBeNull();
  });
});

describe("classSectionInputSchema", () => {
  it("hợp lệ: mã lớp tự viết hoa, tuần chuyển thành mảng", () => {
    const r = classSectionInputSchema.safeParse(valid);
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.code).toBe("IT2101-02");
      expect(r.data.schedule[0].weeks).toHaveLength(15);
      expect(r.data.minToOpen).toBe(15);
    }
  });

  it("vi phạm: tiết bắt đầu > kết thúc", () => {
    const r = classSectionInputSchema.safeParse({ ...valid, schedule: [{ ...valid.schedule[0], startPeriod: 5, endPeriod: 3 }] });
    expect(r.success).toBe(false);
  });

  it("vi phạm: 2 buổi của cùng lớp trùng nhau (dùng hàm luật 3)", () => {
    const r = classSectionInputSchema.safeParse({
      ...valid,
      schedule: [valid.schedule[0], { dayOfWeek: 2, startPeriod: 3, endPeriod: 4, weeks: "10-12", room: "" }],
    });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues[0].message).toContain("Buổi 2 trùng");
  });

  it("biên: 2 buổi cùng giờ nhưng cách tuần → hợp lệ", () => {
    const r = classSectionInputSchema.safeParse({
      ...valid,
      schedule: [
        { dayOfWeek: 2, startPeriod: 1, endPeriod: 3, weeks: "1,3,5", room: "" },
        { dayOfWeek: 2, startPeriod: 1, endPeriod: 3, weeks: "2,4,6", room: "" },
      ],
    });
    expect(r.success).toBe(true);
  });

  it("vi phạm: không có buổi nào, mã lớp sai, sĩ số 0, tối thiểu > tối đa", () => {
    expect(classSectionInputSchema.safeParse({ ...valid, schedule: [] }).success).toBe(false);
    expect(classSectionInputSchema.safeParse({ ...valid, code: "IT2101" }).success).toBe(false);
    expect(classSectionInputSchema.safeParse({ ...valid, capacity: 0 }).success).toBe(false);
    expect(classSectionInputSchema.safeParse({ ...valid, capacity: 10, minToOpen: 20 }).success).toBe(false);
  });

  it("biên: NTTU có 16 tiết/ngày → tiết 16 hợp lệ, tiết 17 vượt giới hạn", () => {
    const evening = { ...valid.schedule[0], startPeriod: 13, endPeriod: 16 };
    expect(classSectionInputSchema.safeParse({ ...valid, schedule: [evening] }).success).toBe(true);
    expect(classSectionInputSchema.safeParse({ ...valid, schedule: [{ ...evening, endPeriod: 17 }] }).success).toBe(false);
  });
});
