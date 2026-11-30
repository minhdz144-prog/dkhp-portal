"""Ngày giờ theo GIỜ VIỆT NAM (UTC+7, không có giờ mùa hè) — bản Python của `src/lib/datetime.ts`.

⚠ Máy chủ chạy giờ UTC: chuỗi người dùng nhập ("2026-11-16T08:00") luôn được hiểu là giờ Việt Nam.
"""

import re
from datetime import UTC, date, datetime, timedelta, timezone

VN_TZ = timezone(timedelta(hours=7), "ICT")

DATE_INPUT_RE = re.compile(r"^\d{4}-\d{2}-\d{2}\Z", re.ASCII)
DATETIME_INPUT_RE = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}\Z", re.ASCII)

WEEKDAYS_VN = ("Chủ nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy")


def _aware(d: datetime) -> datetime:
    return d if d.tzinfo is not None else d.replace(tzinfo=UTC)


def to_vn(d: datetime) -> datetime:
    return _aware(d).astimezone(VN_TZ)


def parse_date_vn(value: str, end_of_day: bool = False) -> datetime:
    """`parseDateVN`: "2026-11-16" → 00:00:00 giờ VN (hoặc 23:59:59.999 nếu `end_of_day`), trả về UTC."""
    d = date.fromisoformat(value)
    if end_of_day:
        local = datetime(d.year, d.month, d.day, 23, 59, 59, 999_000, tzinfo=VN_TZ)
    else:
        local = datetime(d.year, d.month, d.day, tzinfo=VN_TZ)
    return local.astimezone(UTC)


def parse_datetime_vn(value: str) -> datetime:
    """`parseDateTimeVN`: "2026-11-16T08:00" → thời điểm 08:00 giờ VN (UTC)."""
    return datetime.fromisoformat(f"{value}:00+07:00").astimezone(UTC)


def to_date_input_vn(d: datetime) -> str:
    return to_vn(d).strftime("%Y-%m-%d")


def to_datetime_input_vn(d: datetime) -> str:
    return to_vn(d).strftime("%Y-%m-%dT%H:%M")


def format_date_vn(d: datetime) -> str:
    """ "16/11/2026"."""
    return to_vn(d).strftime("%d/%m/%Y")


def format_datetime_vn(d: datetime) -> str:
    """ "08:00 16/11/2026" — dùng cả trong thông báo lỗi của luật đăng ký."""
    return to_vn(d).strftime("%H:%M %d/%m/%Y")


def format_long_date_vn(d: datetime) -> str:
    """ "Thứ Ba, 10/11/2026" — thứ tính theo NGÀY Việt Nam."""
    local = to_vn(d)
    weekday = (local.weekday() + 1) % 7  # Python: 0 = Thứ 2; JS getUTCDay: 0 = Chủ nhật
    return f"{WEEKDAYS_VN[weekday]}, {local.strftime('%d/%m/%Y')}"
