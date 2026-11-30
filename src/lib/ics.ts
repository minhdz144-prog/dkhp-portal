import { PERIOD_TIMES } from "@/lib/constants";
import { safeFileName } from "@/lib/csv";

/**
 * XUẤT THỜI KHÓA BIỂU RA LỊCH .ics (iCalendar — RFC 5545) — T4.05. Hàm THUẦN, không đụng DB (dễ unit test).
 *
 * - Mỗi buổi học × mỗi tuần học → 1 VEVENT riêng (lịch học thường không đều tuần, ví dụ "1–5, 7–15";
 *   sự kiện riêng lẻ đơn giản và chắc chắn hơn RRULE + EXDATE trên mọi ứng dụng lịch).
 * - Giờ địa phương kèm TZID=Asia/Ho_Chi_Minh + khối VTIMEZONE (+07:00, không có giờ mùa hè)
 *   → hiện đúng giờ dù điện thoại đang ở múi giờ khác.
 * - Tuần 1 = tuần (Thứ 2 → Chủ nhật) chứa ngày bắt đầu học kỳ, tính theo lịch Việt Nam.
 * - Giờ tiết lấy từ PERIOD_TIMES (bảng chính thức của NTTU).
 */

export type IcsSession = {
  /** khóa ổn định của buổi (vd. "<id lớp>-0") → UID ổn định: nhập lại không nhân đôi sự kiện */
  key: string;
  courseCode: string;
  title: string;
  /** vd. "SE3005-01 · A.301" */
  subtitle: string;
  /** 2 = Thứ 2 … 8 = Chủ nhật */
  dayOfWeek: number;
  startPeriod: number;
  endPeriod: number;
  weeks: number[];
};

export type IcsInput = {
  calendarName: string;
  /** ngày bắt đầu học kỳ (ISO, mốc UTC như lưu trong DB) */
  semesterStart: string;
  sessions: IcsSession[];
  /** thời điểm tạo (DTSTAMP) — truyền vào để kết quả tất định khi kiểm thử */
  now: Date;
};

const VN_OFFSET_MS = 7 * 3_600_000;
const DAY_MS = 86_400_000;
const pad = (n: number) => String(n).padStart(2, "0");

/** Escape giá trị TEXT theo RFC 5545 §3.3.11: \ ; , và xuống dòng. */
export function escapeIcsText(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/**
 * Gập dòng dài hơn 75 OCTET (byte UTF-8, không phải ký tự) — RFC 5545 §3.1: dòng tiếp theo bắt đầu bằng 1 dấu cách.
 * Không cắt giữa 1 ký tự nhiều byte (tiếng Việt có dấu chiếm 2–3 byte).
 */
export function foldIcsLine(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let current = "";
  let bytes = 0;
  for (const ch of line) {
    const size = encoder.encode(ch).length;
    const limit = parts.length === 0 ? 75 : 74; // dòng nối có 1 byte dấu cách ở đầu
    if (bytes + size > limit) {
      parts.push(current);
      current = "";
      bytes = 0;
    }
    current += ch;
    bytes += size;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

/** Ngày lịch VN (năm, tháng 0–11, ngày) của 1 thời điểm. */
function vnCalendarDay(date: Date): { y: number; m: number; d: number } {
  const shifted = new Date(date.getTime() + VN_OFFSET_MS);
  return { y: shifted.getUTCFullYear(), m: shifted.getUTCMonth(), d: shifted.getUTCDate() };
}

/** Ngày (YYYYMMDD) của buổi học: tuần `week`, thứ `dayOfWeek`, tuần 1 chứa ngày bắt đầu học kỳ. */
export function sessionDate(semesterStart: Date, week: number, dayOfWeek: number): string {
  const { y, m, d } = vnCalendarDay(semesterStart);
  const startUtc = Date.UTC(y, m, d);
  const mondayOffset = (new Date(startUtc).getUTCDay() + 6) % 7; // 0 = Thứ 2 … 6 = Chủ nhật
  const target = new Date(startUtc - mondayOffset * DAY_MS + ((week - 1) * 7 + (dayOfWeek - 2)) * DAY_MS);
  return `${target.getUTCFullYear()}${pad(target.getUTCMonth() + 1)}${pad(target.getUTCDate())}`;
}

const toIcsTime = (hhmm: string) => `${hhmm.replace(":", "")}00`;
const utcStamp = (d: Date) =>
  `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;

const VTIMEZONE = [
  "BEGIN:VTIMEZONE",
  "TZID:Asia/Ho_Chi_Minh",
  "BEGIN:STANDARD",
  "DTSTART:19700101T000000",
  "TZOFFSETFROM:+0700",
  "TZOFFSETTO:+0700",
  "TZNAME:ICT",
  "END:STANDARD",
  "END:VTIMEZONE",
];

/** Tạo nội dung file .ics (dòng kết thúc CRLF như chuẩn yêu cầu). */
export function buildTimetableIcs(input: IcsInput): string {
  const start = new Date(input.semesterStart);
  const stamp = utcStamp(input.now);
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Lo Trinh//Thoi khoa bieu//VI",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcsText(input.calendarName)}`,
    "X-WR-TIMEZONE:Asia/Ho_Chi_Minh",
    ...VTIMEZONE,
  ];

  for (const s of input.sessions) {
    const from = PERIOD_TIMES[s.startPeriod - 1];
    const to = PERIOD_TIMES[s.endPeriod - 1];
    if (!from || !to) continue; // dữ liệu tiết ngoài bảng giờ → bỏ qua thay vì tạo giờ sai
    const periods = s.startPeriod === s.endPeriod ? `tiết ${s.startPeriod}` : `tiết ${s.startPeriod}–${s.endPeriod}`;
    for (const week of [...new Set(s.weeks)].sort((a, b) => a - b)) {
      const day = sessionDate(start, week, s.dayOfWeek);
      lines.push(
        "BEGIN:VEVENT",
        `UID:${s.key}-w${week}@lotrinh`,
        `DTSTAMP:${stamp}`,
        `DTSTART;TZID=Asia/Ho_Chi_Minh:${day}T${toIcsTime(from.start)}`,
        `DTEND;TZID=Asia/Ho_Chi_Minh:${day}T${toIcsTime(to.end)}`,
        `SUMMARY:${escapeIcsText(`${s.courseCode} ${s.title}`)}`,
        `LOCATION:${escapeIcsText(s.subtitle)}`,
        `DESCRIPTION:${escapeIcsText(`${s.subtitle}\n${periods} · tuần ${week}`)}`,
        "END:VEVENT",
      );
    }
  }
  lines.push("END:VCALENDAR");
  return lines.map(foldIcsLine).join("\r\n") + "\r\n";
}

/** Response tải file .ics (dùng chung cho route của SV và GV). Không cache: dữ liệu theo từng người. */
export function icsFileResponse(content: string, fileName: string): Response {
  return new Response(content, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="${safeFileName(fileName)}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
