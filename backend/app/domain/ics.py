"""Xuất thời khóa biểu ra lịch .ics (iCalendar — RFC 5545) — bản Python của `src/lib/ics.ts`.

- Mỗi buổi học × mỗi tuần học → 1 VEVENT riêng (đơn giản, chắc chắn hơn RRULE + EXDATE trên mọi ứng dụng lịch).
- Giờ địa phương kèm TZID=Asia/Ho_Chi_Minh + khối VTIMEZONE (+07:00).
- Tuần 1 = tuần (Thứ 2 → Chủ nhật) chứa ngày bắt đầu học kỳ, theo lịch Việt Nam.
"""

import re
from datetime import UTC, datetime, timedelta
from typing import TypedDict

from app.domain.constants import PERIOD_TIMES


class IcsSession(TypedDict):
    key: str
    courseCode: str
    title: str
    subtitle: str
    dayOfWeek: int
    startPeriod: int
    endPeriod: int
    weeks: list[int]


class IcsInput(TypedDict):
    calendarName: str
    semesterStart: str  # ISO (mốc UTC như trong DB)
    sessions: list[IcsSession]
    now: datetime


_VN_OFFSET = timedelta(hours=7)
_NEWLINE = re.compile(r"\r?\n")


def escape_ics_text(value: str) -> str:
    """Escape giá trị TEXT theo RFC 5545 §3.3.11: \\ ; , và xuống dòng."""
    value = value.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,")
    return _NEWLINE.sub("\\\\n", value)


def fold_ics_line(line: str) -> str:
    """Gập dòng dài hơn 75 OCTET (byte UTF-8) — không cắt giữa 1 ký tự nhiều byte."""
    if len(line.encode("utf-8")) <= 75:
        return line
    parts: list[str] = []
    current = ""
    size_now = 0
    for ch in line:
        size = len(ch.encode("utf-8"))
        limit = 75 if not parts else 74  # dòng nối có 1 byte dấu cách ở đầu
        if size_now + size > limit:
            parts.append(current)
            current = ""
            size_now = 0
        current += ch
        size_now += size
    parts.append(current)
    return "\r\n ".join(parts)


def _parse_iso(value: str) -> datetime:
    d = datetime.fromisoformat(value.replace("Z", "+00:00"))
    return d if d.tzinfo is not None else d.replace(tzinfo=UTC)


def session_date(semester_start: datetime, week: int, day_of_week: int) -> str:
    """Ngày (YYYYMMDD) của buổi học: tuần `week`, thứ `day_of_week` (2 = Thứ 2 … 8 = CN)."""
    start_day = (semester_start.astimezone(UTC) + _VN_OFFSET).date()
    monday_offset = start_day.weekday()  # 0 = Thứ 2 … 6 = Chủ nhật
    target = start_day + timedelta(days=-monday_offset + (week - 1) * 7 + (day_of_week - 2))
    return target.strftime("%Y%m%d")


def _ics_time(hhmm: str) -> str:
    return hhmm.replace(":", "", 1) + "00"


def _utc_stamp(d: datetime) -> str:
    return d.astimezone(UTC).strftime("%Y%m%dT%H%M%SZ")


VTIMEZONE = (
    "BEGIN:VTIMEZONE",
    "TZID:Asia/Ho_Chi_Minh",
    "BEGIN:STANDARD",
    "DTSTART:19700101T000000",
    "TZOFFSETFROM:+0700",
    "TZOFFSETTO:+0700",
    "TZNAME:ICT",
    "END:STANDARD",
    "END:VTIMEZONE",
)


def _period(index: int):
    # Mảng JS ngoài phạm vi → undefined; Python chỉ số âm sẽ lấy từ cuối → phải chặn tường minh
    return PERIOD_TIMES[index - 1] if 1 <= index <= len(PERIOD_TIMES) else None


def build_timetable_ics(data: IcsInput) -> str:
    """Nội dung tệp .ics (dòng kết thúc CRLF)."""
    start = _parse_iso(data["semesterStart"])
    stamp = _utc_stamp(data["now"])
    lines: list[str] = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Lo Trinh//Thoi khoa bieu//VI",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
        f"X-WR-CALNAME:{escape_ics_text(data['calendarName'])}",
        "X-WR-TIMEZONE:Asia/Ho_Chi_Minh",
        *VTIMEZONE,
    ]
    for s in data["sessions"]:
        frm = _period(s["startPeriod"])
        to = _period(s["endPeriod"])
        if frm is None or to is None:
            continue  # tiết ngoài bảng giờ → bỏ qua thay vì tạo giờ sai
        if s["startPeriod"] == s["endPeriod"]:
            periods = f"tiết {s['startPeriod']}"
        else:
            periods = f"tiết {s['startPeriod']}–{s['endPeriod']}"
        for week in sorted(set(s["weeks"])):
            day = session_date(start, week, s["dayOfWeek"])
            lines.extend(
                (
                    "BEGIN:VEVENT",
                    f"UID:{s['key']}-w{week}@lotrinh",
                    f"DTSTAMP:{stamp}",
                    f"DTSTART;TZID=Asia/Ho_Chi_Minh:{day}T{_ics_time(frm['start'])}",
                    f"DTEND;TZID=Asia/Ho_Chi_Minh:{day}T{_ics_time(to['end'])}",
                    f"SUMMARY:{escape_ics_text(f'{s["courseCode"]} {s["title"]}')}",
                    f"LOCATION:{escape_ics_text(s['subtitle'])}",
                    f"DESCRIPTION:{escape_ics_text(f'{s["subtitle"]}\n{periods} · tuần {week}')}",
                    "END:VEVENT",
                )
            )
    lines.append("END:VCALENDAR")
    return "\r\n".join(fold_ics_line(line) for line in lines) + "\r\n"
