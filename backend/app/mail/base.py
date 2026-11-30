"""Kiểu trung lập cho gửi mail — nhà cung cấp (`fake`, `smtp`) cài `Mailer`."""

from dataclasses import dataclass
from typing import Protocol


@dataclass(frozen=True)
class Mail:
    to: str
    subject: str
    text: str


class SendError(Exception):
    """Gửi hỏng. `delivered_unknown=True` = nội dung đã (hoặc có thể đã) tới máy chủ nhận — phải coi như ĐÃ GỬI.

    Chỉ mang TÊN lớp lỗi: chuỗi lỗi của SMTP chứa địa chỉ người nhận, có khi cả tên đăng nhập.
    """

    def __init__(self, kind: str, *, delivered_unknown: bool) -> None:
        super().__init__(kind)
        self.kind = kind
        self.delivered_unknown = delivered_unknown


class Mailer(Protocol):
    async def send(self, mail: Mail) -> None:
        """Gửi xong thì trả về; hỏng thì ném `SendError`."""
        ...
