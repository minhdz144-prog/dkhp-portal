"""Mail thật qua SMTP (TLS ngầm, cổng 465) bằng `smtplib` có sẵn — chạy trong thread, hạn 10 s mỗi bước.

Gọi TỪNG bước thay vì `send_message()` để biết hỏng ở đâu: trước DATA / bị từ chối rõ ràng → chắc chắn chưa gửi; đứt
giữa lúc đẩy nội dung → không rõ, phải coi như đã gửi (mã có thể đang nằm trong hộp thư của người nhận).
"""

import asyncio
import smtplib
import ssl
from email import policy
from email.message import EmailMessage
from email.utils import formatdate, make_msgid

from app.core.config import Settings
from app.mail.base import Mail, SendError

STEP_TIMEOUT_S = 10


class SmtpMailer:
    def __init__(self, s: Settings) -> None:
        self.s = s

    def _message(self, mail: Mail) -> EmailMessage:
        msg = EmailMessage()
        sender = self.s.mail_from or self.s.mail_smtp_user
        msg["From"] = f"Ntt.site <{sender}>"
        msg["To"] = mail.to
        msg["Subject"] = mail.subject
        msg["Date"] = formatdate(localtime=False)
        msg["Message-ID"] = make_msgid(domain=sender.rpartition("@")[2] or None)
        msg["Auto-Submitted"] = "auto-generated"  # hộp thư không tự trả lời vắng mặt
        msg.set_content(mail.text)
        return msg

    def _send_sync(self, mail: Mail) -> None:
        sender = self.s.mail_from or self.s.mail_smtp_user
        client: smtplib.SMTP_SSL | None = None
        in_data = False
        try:
            # policy.SMTP = xuống dòng CRLF. `smtplib.data(bytes)` gửi NGUYÊN VĂN (chỉ tự sửa xuống dòng khi nhận str);
            # mặc định của EmailMessage là LF trần → máy chủ mail từ chối thư
            payload = self._message(mail).as_bytes(policy=policy.SMTP)
            client = smtplib.SMTP_SSL(
                self.s.mail_smtp_host,
                self.s.mail_smtp_port,
                timeout=STEP_TIMEOUT_S,
                context=ssl.create_default_context(),
            )
            client.login(self.s.mail_smtp_user, self.s.mail_smtp_password.get_secret_value())
            client.ehlo_or_helo_if_needed()
            for code, _ in (client.mail(sender), client.rcpt(mail.to)):
                if code not in (250, 251):
                    raise SendError("SMTPRefused", delivered_unknown=False)
            in_data = True
            code, _ = client.data(payload)
            in_data = False
            if code != 250:
                raise SendError("SMTPDataRefused", delivered_unknown=False)
        except SendError:
            raise
        except (smtplib.SMTPException, OSError, ValueError) as e:  # ValueError gồm UnicodeEncodeError (địa chỉ lạ)
            # SMTPResponseException (có mã trả lời) trong DATA = máy chủ từ chối rõ ràng; đứt kết nối = không rõ
            unknown = in_data and not isinstance(e, smtplib.SMTPResponseException)
            raise SendError(type(e).__name__, delivered_unknown=unknown) from None
        finally:
            if client is not None:
                try:
                    client.quit()
                except (smtplib.SMTPException, OSError):
                    client.close()

    async def send(self, mail: Mail) -> None:
        await asyncio.to_thread(self._send_sync, mail)
