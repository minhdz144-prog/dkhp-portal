"""Mail GIẢ (kiểm thử, E2E, quay video): ghi vào `mail_outbox` (TTL 1 giờ), không ra mạng. Bị cấm trên Vercel."""

from datetime import datetime, timedelta

from pymongo.asynchronous.database import AsyncDatabase

from app.core.db import Doc
from app.mail.base import Mail

OUTBOX_TTL = timedelta(hours=1)


class FakeMailer:
    def __init__(self, db: AsyncDatabase[Doc], now: datetime) -> None:
        self.db = db
        self.now = now

    async def send(self, mail: Mail) -> None:
        await self.db["mail_outbox"].insert_one(
            {
                "to": mail.to,
                "subject": mail.subject,
                "text": mail.text,
                "createdAt": self.now,
                "expiresAt": self.now + OUTBOX_TTL,
            }
        )
