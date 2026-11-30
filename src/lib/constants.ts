/**
 * Hằng số nghiệp vụ dùng được ở CẢ client và server — nguồn DUY NHẤT.
 * (Hằng số dùng chung server + trình duyệt — không phụ thuộc thư viện máy chủ nào.)
 */

/** Điểm tổng kết tối thiểu (thang 10, điểm chữ D) để học phần tiên quyết được tính là ĐẠT — luật 2. */
export const DEFAULT_PASS_SCORE = 4;

/**
 * Giờ bắt đầu – kết thúc từng tiết theo bảng CHÍNH THỨC của NTTU ("Thời gian bắt đầu và kết thúc tiết dạy học",
 * ảnh Minh cung cấp — docs/khao-sat/he-thong-sau-dang-nhap.md mục 1). Phần tử thứ i là tiết i + 1. Giờ Việt Nam.
 * Buổi: sáng 1–6, chiều 7–12, tối 13–16.
 */
export const PERIOD_TIMES: readonly { start: string; end: string }[] = [
  { start: "07:00", end: "07:50" },
  { start: "07:50", end: "08:40" },
  { start: "08:40", end: "09:30" },
  { start: "09:40", end: "10:30" },
  { start: "10:30", end: "11:20" },
  { start: "11:20", end: "12:10" },
  { start: "13:00", end: "13:50" },
  { start: "13:50", end: "14:40" },
  { start: "14:40", end: "15:30" },
  { start: "15:40", end: "16:30" },
  { start: "16:30", end: "17:20" },
  { start: "17:20", end: "18:10" },
  { start: "18:15", end: "19:05" },
  { start: "19:05", end: "19:55" },
  { start: "20:05", end: "20:55" },
  { start: "20:55", end: "21:45" },
];

/** Số tiết tối đa trong ngày (16 tiết như NTTU) — khớp `MAX_PERIOD` của model ClassSection. */
export const MAX_PERIOD_PER_DAY = PERIOD_TIMES.length;
