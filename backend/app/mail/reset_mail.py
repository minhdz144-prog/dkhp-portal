"""Nội dung thư mã đặt lại mật khẩu — KHÔNG liên kết, logo, họ tên, mã SV (thư trông càng giống lừa đảo càng nguy hiểm;
thư lạc sang người khác không được lộ gì). Thân thư không viết "Ntt.site": ứng dụng mail tự biến nó thành liên kết.
"""

from datetime import datetime

from app.domain.datetime_vn import to_vn
from app.mail.base import Mail


def reset_mail(to: str, code: str, expires_at: datetime) -> Mail:
    until = to_vn(expires_at)
    return Mail(
        to=to,
        subject="Mã đặt lại mật khẩu Ntt.site",
        text=(
            f"Mã đặt lại mật khẩu của bạn: {code}\n"
            "\n"
            f"Mã dùng được 1 lần, hết hạn lúc {until:%H:%M} ngày {until:%d/%m/%Y} (10 phút).\n"
            "Nhập mã ở đúng trang bạn vừa mở. Đừng đưa mã cho bất kỳ ai.\n"
            "\n"
            "Không phải bạn yêu cầu? Cứ bỏ qua thư này — mật khẩu của bạn không thay đổi.\n"
            "\n"
            "Thư gửi từ cổng độc lập, không phải trang chính thức của Trường ĐH Nguyễn Tất Thành.\n"
        ),
    )
