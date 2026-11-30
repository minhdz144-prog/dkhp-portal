import { describe, expect, it } from "vitest";
import { buildTimetableIcs, escapeIcsText, foldIcsLine, sessionDate, type IcsSession } from "@/lib/ics";

/** Mốc UTC của 00:00 giờ VN ngày yyyy-mm-dd (cách dữ liệu học kỳ được lưu) */
const vnMidnight = (ymd: string) => new Date(`${ymd}T00:00:00+07:00`);

describe("escapeIcsText — RFC 5545 §3.3.11", () => {
  it("escape \\ ; , và xuống dòng", () => {
    expect(escapeIcsText("a,b;c\\d\ne")).toBe("a\\,b\\;c\\\\d\\ne");
  });
  it("tiếng Việt giữ nguyên", () => {
    expect(escapeIcsText("Cơ sở dữ liệu")).toBe("Cơ sở dữ liệu");
  });
});

describe("foldIcsLine — gập ở 75 byte, không cắt giữa ký tự UTF-8", () => {
  it("dòng ngắn giữ nguyên", () => {
    expect(foldIcsLine("SUMMARY:SE3005 Kiểm thử")).toBe("SUMMARY:SE3005 Kiểm thử");
  });
  it("dòng dài tiếng Việt: mỗi dòng vật lý ≤ 75 byte, nối lại đúng như cũ", () => {
    const line = `DESCRIPTION:${"Phát triển ứng dụng – học phần chuyên ngành kỹ thuật phần mềm ".repeat(4)}`;
    const folded = foldIcsLine(line);
    const physical = folded.split("\r\n");
    expect(physical.length).toBeGreaterThan(1);
    for (const p of physical) expect(new TextEncoder().encode(p).length).toBeLessThanOrEqual(75);
    for (const p of physical.slice(1)) expect(p.startsWith(" ")).toBe(true);
    expect(folded.replace(/\r\n /g, "")).toBe(line);
  });
});

describe("sessionDate — tuần 1 là tuần chứa ngày bắt đầu học kỳ (lịch VN)", () => {
  it("học kỳ bắt đầu Thứ 2 (15/02/2027)", () => {
    const start = vnMidnight("2027-02-15");
    expect(sessionDate(start, 1, 2)).toBe("20270215");
    expect(sessionDate(start, 1, 8)).toBe("20270221"); // Chủ nhật cùng tuần
    expect(sessionDate(start, 3, 4)).toBe("20270303"); // Thứ 4 tuần 3
  });
  it("học kỳ bắt đầu Thứ 3 (01/09/2026) → Thứ 2 tuần 1 là 31/08", () => {
    const start = vnMidnight("2026-09-01");
    expect(sessionDate(start, 1, 2)).toBe("20260831");
    expect(sessionDate(start, 1, 3)).toBe("20260901");
  });
  it("qua năm mới", () => {
    expect(sessionDate(vnMidnight("2026-12-28"), 2, 2)).toBe("20270104");
  });
  it("mốc UTC là ngày hôm trước (17:00Z) vẫn tính đúng ngày VN", () => {
    expect(sessionDate(new Date("2027-02-14T17:00:00Z"), 1, 2)).toBe("20270215");
  });
});

describe("buildTimetableIcs", () => {
  const sessions: IcsSession[] = [
    { key: "s1-0", courseCode: "SE3005", title: "Kiểm thử phần mềm", subtitle: "SE3005-01 · A.301", dayOfWeek: 2, startPeriod: 1, endPeriod: 3, weeks: [1, 2, 3] },
    { key: "s2-0", courseCode: "IT3201", title: "Mạng, bảo mật; nâng cao", subtitle: "IT3201-01 · B.105", dayOfWeek: 5, startPeriod: 13, endPeriod: 16, weeks: [1, 3] },
  ];
  const ics = buildTimetableIcs({ calendarName: "TKB 2026-2027-HK2", semesterStart: vnMidnight("2027-02-15").toISOString(), sessions, now: new Date("2026-11-10T05:00:00Z") });

  it("khung chuẩn + VTIMEZONE + dòng kết thúc CRLF", () => {
    expect(ics.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("TZID:Asia/Ho_Chi_Minh");
    expect(ics.replace(/\r\n/g, "")).not.toMatch(/\n/); // không có LF lẻ
  });

  it("mỗi buổi × mỗi tuần = 1 sự kiện, UID ổn định", () => {
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(5);
    expect(ics).toContain("UID:s1-0-w2@lotrinh");
    expect(ics).toContain("DTSTAMP:20261110T050000Z");
  });

  it("giờ theo bảng NTTU: tiết 1–3 = 07:00–09:30, tiết 13–16 = 18:15–21:45", () => {
    expect(ics).toContain("DTSTART;TZID=Asia/Ho_Chi_Minh:20270215T070000");
    expect(ics).toContain("DTEND;TZID=Asia/Ho_Chi_Minh:20270215T093000");
    expect(ics).toContain("DTSTART;TZID=Asia/Ho_Chi_Minh:20270304T181500"); // Thứ 5 tuần 3
    expect(ics).toContain("DTEND;TZID=Asia/Ho_Chi_Minh:20270304T214500");
  });

  it("escape nội dung (dấu phẩy, chấm phẩy)", () => {
    expect(ics).toContain("SUMMARY:IT3201 Mạng\\, bảo mật\\; nâng cao");
  });

  it("tiết ngoài bảng giờ → bỏ qua, không tạo giờ sai", () => {
    const bad = buildTimetableIcs({ calendarName: "x", semesterStart: vnMidnight("2027-02-15").toISOString(), sessions: [{ ...sessions[0], endPeriod: 17 }], now: new Date() });
    expect(bad).not.toContain("BEGIN:VEVENT");
  });
});
