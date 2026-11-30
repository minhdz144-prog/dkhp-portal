import { describe, expect, it } from "vitest";
import { rosterToCsv } from "@/lib/roster-csv";
import type { SectionRoster } from "@/server/services/grade.service";

/** Chuyển từ `scripts/check-grades.ts` mục E (T6.05): định dạng tệp CSV danh sách lớp là việc của Next (trình bày). */
const roster: SectionRoster = {
  section: { id: "x", code: "ZZG101-01", courseCode: "ZZG101", courseName: "Học phần chấm điểm", credits: 3, semesterCode: "2098-2099-HK2" },
  weights: { attendance: 10, midterm: 30, final: 60 },
  locked: true,
  rows: [
    { studentId: "a", studentCode: "ZZG001", fullName: "Sinh Viên Một", className: "24DPM1", attendance: 10, midterm: 7, final: 6.5, finalScore: 7, letter: "B" },
    { studentId: "b", studentCode: "ZZG002", fullName: '=HYPERLINK("http://evil.example","bấm")', className: "", attendance: 5, midterm: 2, final: 3, finalScore: 2.9, letter: "F" },
  ],
};

describe("rosterToCsv — xuất danh sách lớp (T4.06)", () => {
  const csv = rosterToCsv(roster);

  it("có BOM UTF-8 (Excel đọc đúng tiếng Việt) + dòng tiêu đề + đủ sinh viên", () => {
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain("MSSV,Họ và tên");
    expect(csv).toContain("ZZG001");
    expect(csv).toContain("ZZG002");
  });

  it("tiêu đề trọng số đúng phần trăm (10%/30%/60%, không phải 1000%)", () => {
    expect(csv).toContain("Chuyên cần (10%)");
    expect(csv).toContain("Giữa kỳ (30%)");
    expect(csv).toContain("Cuối kỳ (60%)");
  });

  it("tên dạng công thức bị vô hiệu hóa (CSV injection) — thêm dấu ' phía trước", () => {
    expect(csv).toContain(`"'=HYPERLINK(`);
    expect(csv).not.toMatch(/,=HYPERLINK/);
  });

  it("điểm đã khóa có đủ tổng kết + điểm chữ", () => {
    expect(csv).toContain(",7,B");
    expect(csv).toContain(",2.9,F");
  });
});
