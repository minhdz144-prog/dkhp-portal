import { describe, expect, it } from "vitest";
import { csvCell, neutralizeFormula, safeFileName, toCsv } from "@/lib/csv";

describe("csvCell — RFC 4180", () => {
  it("ô thường giữ nguyên, null/undefined → rỗng, số giữ dấu chấm thập phân", () => {
    expect(csvCell("Nguyễn Văn An")).toBe("Nguyễn Văn An");
    expect(csvCell(null)).toBe("");
    expect(csvCell(undefined)).toBe("");
    expect(csvCell(8.5)).toBe("8.5");
    expect(csvCell(Number.NaN)).toBe("");
  });
  it("bọc ngoặc kép khi có dấu phẩy, ngoặc kép, xuống dòng, khoảng trắng đầu/cuối", () => {
    expect(csvCell("a,b")).toBe('"a,b"');
    expect(csvCell('nói "xin chào"')).toBe('"nói ""xin chào"""');
    expect(csvCell("dòng 1\ndòng 2")).toBe('"dòng 1\ndòng 2"');
    expect(csvCell(" lề")).toBe('" lề"');
  });
});

describe("chống CSV/formula injection (OWASP)", () => {
  it("chuỗi bắt đầu = + - @ TAB → thêm ' phía trước", () => {
    for (const v of ["=1+1", "+84", "-5", "@SUM(A1)", "\tx"]) expect(neutralizeFormula(v)).toBe(`'${v}`);
    expect(csvCell('=HYPERLINK("http://x","bấm")')).toBe(`"'=HYPERLINK(""http://x"",""bấm"")"`);
  });
  it("chuỗi bình thường và SỐ âm không bị đổi", () => {
    expect(neutralizeFormula("2451010001")).toBe("2451010001");
    expect(csvCell(-1)).toBe("-1");
  });
});

describe("toCsv", () => {
  it("BOM UTF-8 + CRLF + dòng cuối có CRLF", () => {
    const out = toCsv([
      ["MSSV", "Họ và tên", "Tổng kết"],
      ["2451010001", "Trần Thị Bình", 7.25],
    ]);
    expect(out.charCodeAt(0)).toBe(0xfeff);
    expect(out.slice(1)).toBe("MSSV,Họ và tên,Tổng kết\r\n2451010001,Trần Thị Bình,7.25\r\n");
  });
});

describe("safeFileName", () => {
  it("bỏ ký tự đặc biệt / ngoặc kép (chống chèn header)", () => {
    expect(safeFileName('SE3005-01 "x"\r\n.csv')).toBe("SE3005-01-x-.csv");
  });
});
