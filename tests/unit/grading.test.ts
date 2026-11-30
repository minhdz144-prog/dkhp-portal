import { describe, expect, it } from "vitest";
import { computeFinalScore, isPassed, round1, toLetterGrade } from "@/lib/grading";

describe("quy đổi điểm", () => {
  it("biên từng mức điểm chữ", () => {
    expect(toLetterGrade(10)).toEqual({ letter: "A", gpa4: 4 });
    expect(toLetterGrade(8.5).letter).toBe("A");
    expect(toLetterGrade(8.4).letter).toBe("B+");
    expect(toLetterGrade(7).letter).toBe("B");
    expect(toLetterGrade(6.9).letter).toBe("C+");
    expect(toLetterGrade(5.5).letter).toBe("C");
    expect(toLetterGrade(5).letter).toBe("D+");
    expect(toLetterGrade(4).letter).toBe("D");
    expect(toLetterGrade(3.9)).toEqual({ letter: "F", gpa4: 0 });
  });

  it("điểm tổng kết theo trọng số 10/30/60, làm tròn 1 chữ số", () => {
    expect(computeFinalScore({ attendance: 10, midterm: 7, final: 6.5 })).toBe(7)
    expect(computeFinalScore({ attendance: 9, midterm: 8, final: 7.5 })).toBe(7.8);
    expect(computeFinalScore({ attendance: 10, midterm: null, final: 8 })).toBeNull();
    expect(computeFinalScore({ attendance: 10, midterm: 10, final: 0 }, { attendance: 50, midterm: 50, final: 0 })).toBe(10);
  });

  it("làm tròn không lỗi số thực", () => {
    expect(round1(7.25)).toBe(7.3);
    expect(round1(1.005)).toBe(1);
  });

  it("đạt khi ≥ 4", () => {
    expect(isPassed(4)).toBe(true);
    expect(isPassed(3.9)).toBe(false);
    expect(isPassed(null)).toBe(false);
  });
});

import { semesterIndexOf } from "@/lib/academic";

describe("học kỳ thứ mấy của khóa", () => {
  it("khóa 2024 ở HK2 năm học 2026–2027 là học kỳ thứ 6", () => {
    expect(semesterIndexOf(2024, "2026-2027", 2)).toBe(6);
    expect(semesterIndexOf(2026, "2026-2027", 1)).toBe(1);
  });
  it("học kỳ hè / trước khi nhập học → null", () => {
    expect(semesterIndexOf(2024, "2026-2027", 3)).toBeNull();
    expect(semesterIndexOf(2027, "2026-2027", 2)).toBeNull();
  });
});

import { academicRank, cumulativeAverage, weightedAverage } from "@/lib/grading";

describe("điểm trung bình", () => {
  it("trung bình có trọng số tín chỉ, bỏ học phần chưa có điểm", () => {
    const r = weightedAverage([
      { courseId: "a", credits: 3, finalScore: 8.5 }, // A → 4
      { courseId: "b", credits: 2, finalScore: 6 }, // C → 2
      { courseId: "c", credits: 4, finalScore: null },
    ]);
    expect(r).toEqual({ gpa10: 7.5, gpa4: 3.2, credits: 5 });
    expect(weightedAverage([])).toBeNull();
  });

  it("tích lũy: lấy lần điểm cao nhất, chỉ tính học phần đạt", () => {
    const r = cumulativeAverage([
      { courseId: "a", credits: 3, finalScore: 3 }, // trượt
      { courseId: "a", credits: 3, finalScore: 7 }, // học lại đạt B
      { courseId: "b", credits: 2, finalScore: 2 }, // trượt, chưa học lại → không tính
    ]);
    expect(r).toEqual({ gpa10: 7, gpa4: 3, credits: 3 });
  });

  it("xếp loại", () => {
    expect(academicRank(3.6)).toBe("Xuất sắc");
    expect(academicRank(3.19)).toBe("Khá");
    expect(academicRank(2)).toBe("Trung bình");
    expect(academicRank(0.5)).toBe("Kém");
  });
});
