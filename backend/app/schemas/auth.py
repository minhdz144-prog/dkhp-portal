"""Schema xác thực (Pydantic = kiểm tra phía server; Zod ở Next vẫn kiểm tra form)."""

import re
from typing import Annotated, NotRequired, Self, TypedDict

from pydantic import AfterValidator, BaseModel, Field, model_validator

from app.domain.constants import Role


class CurrentUser(TypedDict):
    """Giống `CurrentUser` của `src/lib/auth-guard.ts` — chỉ trường cần thiết, không có token."""

    id: str
    name: str
    username: str
    role: Role
    # Đang dùng mật khẩu ban đầu / mật khẩu tạm → chỉ tới được /auth/* (T11.03). Vắng = không có cờ.
    mustChangePassword: NotRequired[bool]


RequestId = Annotated[str, Field(min_length=20, max_length=128)]


class ResetRequestInput(BaseModel):
    """Quên mật khẩu — bước 1 (T11.04). `previous` = mã yêu cầu trước của CHÍNH người này ("Gửi lại mã")."""

    username: str = Field(min_length=1, max_length=64)
    previous: str | None = Field(default=None, max_length=128)


class ResetFlushInput(BaseModel):
    requestId: RequestId


class LoginInput(BaseModel):
    username: str = Field(min_length=1, max_length=64)
    password: str = Field(min_length=1, max_length=128)


def _letters_and_digits(value: str) -> str:
    """Cùng luật với Zod: có chữ cái và chữ số."""
    if not re.search(r"[A-Za-z]", value) or not re.search(r"\d", value):
        raise ValueError("Mật khẩu mới cần có chữ cái và chữ số.")
    return value


NewPassword = Annotated[str, Field(min_length=8, max_length=128), AfterValidator(_letters_and_digits)]


class ResetConfirmInput(BaseModel):
    """Bước 2: kiểm hình dạng TRƯỚC khi chạm DB (mật khẩu không đạt luật chung không ăn lượt thử)."""

    requestId: RequestId
    code: str = Field(pattern=r"^[0-9]{8}$")
    newPassword: NewPassword


class ChangePasswordInput(BaseModel):
    currentPassword: str = Field(min_length=1, max_length=128)
    newPassword: NewPassword

    @model_validator(mode="after")
    def _rules(self) -> Self:
        if self.newPassword == self.currentPassword:
            raise ValueError("Mật khẩu mới phải khác mật khẩu hiện tại.")
        return self
