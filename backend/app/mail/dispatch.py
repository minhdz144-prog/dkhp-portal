"""CỬA GỬI MAIL DUY NHẤT (T11.04) — mọi chốt chặn ở đây:

  - email trong DB phần lớn là GIẢ, mã SV mẫu có thể trùng SV thật → chỉ gửi tới DANH SÁCH CHO PHÉP, đúng miền;
  - `.local`, địa chỉ lạ, xuống dòng trong header → chặn;
  - hạn mức ngày trừ TRƯỚC khi gửi (đếm nguyên tử).
Kết quả KHÔNG bao giờ lộ ra phản hồi cho người dùng; log chỉ có tên lớp lỗi (không địa chỉ, không nội dung).
"""

import logging
from datetime import datetime, timedelta
from typing import Literal

from pymongo.asynchronous.database import AsyncDatabase

from app.core.config import Settings, effective_mail_provider
from app.core.counters import hit, vn_day
from app.core.db import Doc
from app.mail.base import Mail, Mailer, SendError
from app.mail.fake import FakeMailer
from app.mail.smtp import SmtpMailer

logger = logging.getLogger("lo_trinh")

type Outcome = Literal["sent", "failed", "blocked"]


def deliverable(address: str, s: Settings) -> bool:
    """Địa chỉ được phép nhận mail: đúng dạng, đúng miền trường cấp, có trong danh sách cho phép."""
    to = address.strip().lower()
    local, _, domain = to.rpartition("@")
    if not local or not domain or any(c.isspace() for c in to) or domain.endswith(".local"):
        return False
    if domain not in s.email_domains:
        return False
    allowed = s.mail_allowlist
    # `*@miền` chỉ cho mail GIẢ (E2E): với SMTP thật phải liệt kê từng địa chỉ — không bao giờ gửi được cho cả trường
    return to in allowed or (s.mail_provider == "fake" and f"*@{domain}" in allowed)


def _mailer(db: AsyncDatabase[Doc], now: datetime, s: Settings) -> Mailer | None:
    match effective_mail_provider(s):
        case "fake":
            return FakeMailer(db, now)
        case "smtp":
            return SmtpMailer(s)
        case _:
            return None


async def deliver(db: AsyncDatabase[Doc], mail: Mail, now: datetime, s: Settings) -> Outcome:
    mailer = _mailer(db, now, s)
    to = mail.to.strip().lower()
    if mailer is None or any(c in mail.to + mail.subject for c in "\r\n") or not deliverable(to, s):
        return "blocked"
    day, day_end = vn_day(now)
    # Mail giả đếm riêng: chạy E2E không ăn hạn mức gửi thật trong ngày
    if not await hit(db, f"mail:{s.mail_provider}:{day}", s.mail_per_day, day_end + timedelta(hours=1)):
        logger.warning("[mail] đã hết hạn mức gửi trong ngày")
        return "blocked"
    try:
        await mailer.send(Mail(to, mail.subject, mail.text))
    except SendError as e:
        logger.warning("[mail] gửi không thành công: %s%s", e.kind, " (không rõ đã tới chưa)" * e.delivered_unknown)
        return "sent" if e.delivered_unknown else "failed"
    return "sent"
