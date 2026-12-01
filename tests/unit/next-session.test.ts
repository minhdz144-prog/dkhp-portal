import { describe, expect, it } from "vitest";
import { nextSession, todayEmptyHint, todaySessions } from "@/lib/next-session";

/** Thứ: 2…7, Chủ nhật = 8 (như `dayLabel`). Mỗi buổi có danh sách tuần học của lớp. */
const slot = (code: string, dayOfWeek: number, startPeriod: number, weeks: number[] = range(1, 15)) => ({ code, dayOfWeek, startPeriod, weeks });
function range(from: number, to: number) {
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}

describe("nextSession — buổi học/dạy kế tiếp sau hôm nay (ô 'Hôm nay')", () => {
  it("còn buổi trong tuần → buổi sớm nhất SAU hôm nay (ngày trước, rồi tiết), không phải tuần sau", () => {
    const items = [slot("A", 2, 1), slot("B", 5, 4), slot("C", 5, 1), slot("D", 6, 1)];
    expect(nextSession(items, 3, 5)).toEqual({ item: items[2], nextWeek: false });
  });

  it("Chủ nhật → buổi sớm nhất của tuần sau (lỗi cũ: chỉ tìm trong cùng tuần nên không hiện gì)", () => {
    const items = [slot("A", 2, 4), slot("B", 2, 1), slot("C", 6, 1)];
    expect(nextSession(items, 8, 5)).toEqual({ item: items[1], nextWeek: true });
  });

  it("Thứ 7 chỉ có buổi Thứ 7 → buổi Thứ 7 của tuần sau (hôm nay không tính là 'kế tiếp')", () => {
    const items = [slot("A", 7, 1)];
    expect(nextSession(items, 7, 5)).toEqual({ item: items[0], nextWeek: true });
  });

  it("tuần sau theo ĐÚNG danh sách tuần học: lớp kết thúc ở tuần này thì bỏ qua", () => {
    const items = [slot("hết ở tuần 5", 2, 1, range(1, 5)), slot("từ tuần 6", 4, 1, range(6, 15))];
    expect(nextSession(items, 8, 5)).toEqual({ item: items[1], nextWeek: true });
  });

  it("trong tuần cũng lọc theo tuần học: lớp chưa bắt đầu ở tuần này thì không phải 'kế tiếp' trong tuần", () => {
    const items = [slot("từ tuần 6", 4, 1, range(6, 15)), slot("tuần này", 2, 1, range(1, 15))];
    expect(nextSession(items, 3, 5)).toEqual({ item: items[1], nextWeek: true });
  });

  it("tuần cuối học kỳ, hết buổi → không có buổi kế tiếp", () => {
    expect(nextSession([slot("A", 2, 1), slot("B", 5, 1)], 8, 15)).toBeNull();
  });

  it("ngoài thời gian học kỳ (tuần = null) → theo lịch tuần mẫu như trước: trong tuần hoặc vòng sang tuần sau", () => {
    const items = [slot("A", 2, 1), slot("B", 6, 1)];
    expect(nextSession(items, 3, null)).toEqual({ item: items[1], nextWeek: false });
    expect(nextSession(items, 8, null)).toEqual({ item: items[0], nextWeek: true });
  });

  it("không có buổi nào → null; không làm đổi thứ tự mảng đầu vào", () => {
    expect(nextSession([], 8, 5)).toBeNull();
    const items = [slot("B", 6, 1), slot("A", 2, 1)];
    nextSession(items, 8, 5);
    expect(items.map((i) => i.code)).toEqual(["B", "A"]);
  });
});

describe("todaySessions — buổi của hôm nay (ô Hôm nay + số liệu dải chào GV, Gđ 15)", () => {
  it("đúng thứ + đúng tuần học hiện tại, sắp theo tiết", () => {
    const items = [slot("A", 3, 7), slot("B", 3, 1), slot("C", 4, 1), slot("D", 3, 4, [9, 10])];
    expect(todaySessions(items, 3, 5).map((i) => i.code)).toEqual(["B", "A"]);
  });
  it("ngoài học kỳ (tuần = null) → mọi buổi đúng thứ (lịch tuần mẫu, như ô Hôm nay cũ)", () => {
    const items = [slot("A", 3, 7), slot("D", 3, 4, [9, 10]), slot("C", 4, 1)];
    expect(todaySessions(items, 3, null).map((i) => i.code)).toEqual(["D", "A"]);
  });
  it("không sửa mảng đầu vào", () => {
    const items = [slot("A", 3, 7), slot("B", 3, 1)];
    todaySessions(items, 3, 5);
    expect(items.map((i) => i.code)).toEqual(["A", "B"]);
  });
});

// Gđ 16 (T16.06 — A4): thẻ "Hôm nay" khi KHÔNG có buổi nào — trước chỉ "Hôm nay không có buổi học nào." (gần như trống)
describe("todayEmptyHint — câu gợi ý của thẻ 'Hôm nay' khi hôm nay trống", () => {
  const sem = { name: "Học kỳ 2 năm học 2026–2027", startDate: "2027-02-14T17:00:00.000Z", endDate: "2027-06-30T16:59:59.000Z" };
  it("chưa có lớp nào trong học kỳ → nói rõ + chỉ hành động (SV: đăng ký; GV: chưa được phân công)", () => {
    expect(todayEmptyHint({ items: [], currentWeek: null, semester: sem }, "học", new Date("2026-12-01T03:00:00Z"))).toEqual({
      kind: "no-classes",
      text: "Bạn chưa có lớp nào trong Học kỳ 2 năm học 2026–2027.",
    });
    expect(todayEmptyHint({ items: [], currentWeek: 3, semester: sem }, "dạy", new Date("2027-03-01T03:00:00Z"))?.text).toBe(
      "Bạn chưa được phân công lớp nào trong Học kỳ 2 năm học 2026–2027.",
    );
  });
  it("có lớp nhưng học kỳ CHƯA bắt đầu → ngày bắt đầu (giờ VN)", () => {
    expect(todayEmptyHint({ items: [slot("A", 2, 1)], currentWeek: null, semester: sem }, "học", new Date("2026-12-01T03:00:00Z"))).toEqual({
      kind: "not-started",
      text: "Học kỳ bắt đầu ngày 15/02/2027.",
    });
  });
  it("có lớp, đang trong học kỳ → không thêm gợi ý (đã có 'Buổi kế tiếp')", () => {
    expect(todayEmptyHint({ items: [slot("A", 2, 1)], currentWeek: 3, semester: sem }, "học", new Date("2027-03-01T03:00:00Z"))).toBeNull();
  });
});
