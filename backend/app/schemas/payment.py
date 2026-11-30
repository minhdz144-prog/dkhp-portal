"""Dữ liệu GHI của thanh toán học phí (Gđ 14, P3) — Pydantic ≡ Zod (`src/validations/payment.ts`, `tuition.ts`).

Số tiền: `StrictInt` (không nhận "1000"/true/1.5). Mã lệnh: `HP` + yyMMdd + 12 base32 (không bao giờ là ObjectId).
Chuỗi trả về VNPay ≤ 4 KB (kiểm sâu hơn ở `vnpay.parse_vnp_query`). KHÔNG có trường URL nào nhận từ trình duyệt.
"""

from typing import Annotated, Literal

from pydantic import BaseModel, Field, StrictInt

from app.schemas.admin import ObjectIdStr, text

TxnRef = Annotated[str, text(pattern=r"HP[0-9]{6}[A-Z2-7]{12}", trim=False)]


class PaymentCreateInput(BaseModel):
    semesterId: ObjectIdStr
    expectedAmount: Annotated[StrictInt, Field(ge=0, le=1_000_000_000)]  # CHỈ để đối chiếu — số tiền tính ở máy chủ


class PaymentSyncInput(BaseModel):
    returnQuery: Annotated[str, Field(max_length=4096)] | None = None


class FakeCompleteInput(BaseModel):
    outcome: Literal["success", "success_no_ipn", "cancel", "insufficient"]


class IpnInput(BaseModel):
    """Route Next chuyển NGUYÊN chuỗi truy vấn của VNPay (không phân tích ở Next)."""

    query: Annotated[str, Field(max_length=8192)]
