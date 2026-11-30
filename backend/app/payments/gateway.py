"""Cổng thanh toán (Gđ 14, P3): VNPay sandbox THẬT (`httpx`, có sẵn) hoặc cổng GIẢ LẬP trong app (kiểm thử, không ra
mạng).

Cả 2 cổng trả kết quả truy vấn qua CÙNG `vnpay.querydr_outcome` (kiểm chữ ký phản hồi) → đường xác nhận không có nhánh
riêng
cho đồ giả. Cổng giả LUÔN ký bằng `TEST_VNPAY_SECRET` (không bao giờ bằng bí mật thật trong `.env.local` — RT5).
"""

from datetime import datetime, timedelta
from typing import Protocol
from uuid import uuid4

import httpx
from pymongo.asynchronous.database import AsyncDatabase

from app.core.db import Doc
from app.payments import vnpay
from app.payments.fake_gateway import fake_querydr_response
from app.payments.vnpay import GatewayConfig, QueryFailure, VerifiedResult

__all__ = ["GatewayConfig", "PaymentGateway", "QueryOutcome"]

type QueryOutcome = VerifiedResult | QueryFailure
QUERY_TIMEOUT_S = 10.0


class PaymentGateway(Protocol):
    config: GatewayConfig

    def pay_url(self, order: Doc) -> str: ...

    async def query(self, order: Doc, now: datetime) -> QueryOutcome: ...


def pay_params(cfg: GatewayConfig, order: Doc) -> dict[str, str]:
    """Tham số `vnp_Command=pay` (2.1.0). Số tiền × 100; ngày GMT+7; ReturnUrl lấy từ CẤU HÌNH (không từ request)."""
    expires: datetime = order["expiresAt"]
    return {
        "vnp_Version": vnpay.VERSION,
        "vnp_Command": "pay",
        "vnp_TmnCode": cfg.tmn_code,
        "vnp_Amount": str(int(order["amount"]) * 100),
        "vnp_CreateDate": order["createDateVn"],
        "vnp_CurrCode": "VND",
        "vnp_IpAddr": order["ipAddr"],
        "vnp_Locale": "vn",
        "vnp_OrderInfo": order["orderInfo"],
        "vnp_OrderType": "other",
        "vnp_ReturnUrl": cfg.return_url,
        "vnp_ExpireDate": vnpay.vn_time(expires),
        "vnp_TxnRef": order["txnRef"],
    }


class VnpayGateway:
    def __init__(self, cfg: GatewayConfig, transport: httpx.AsyncBaseTransport | None = None) -> None:
        self.config = cfg
        self._transport = transport

    def pay_url(self, order: Doc) -> str:
        return vnpay.build_pay_url(self.config.pay_url, pay_params(self.config, order), self.config.secret)

    async def query(self, order: Doc, now: datetime) -> QueryOutcome:
        cfg = self.config
        body = vnpay.querydr_body(
            secret=cfg.secret,
            request_id=uuid4().hex,  # 32 ký tự, mới mỗi lần (VNPay báo 94 nếu trùng)
            tmn_code=cfg.tmn_code,
            txn_ref=order["txnRef"],
            transaction_date=order["createDateVn"],
            create_date=vnpay.vn_time(now),
            ip_addr=cfg.server_ip,
            order_info=f"Kiem tra giao dich {order['txnRef']}",
        )
        try:
            async with httpx.AsyncClient(timeout=QUERY_TIMEOUT_S, transport=self._transport) as client:
                res = await client.post(cfg.api_url, json=body)
                data: object = res.json()
        except (httpx.HTTPError, ValueError):
            return "retry"
        return vnpay.querydr_outcome(data, cfg.secret, cfg.tmn_code, order["txnRef"])


class FakeGateway:
    """Cổng GIẢ LẬP: trình duyệt sang trang `/sinh-vien/hoc-phi/cong-gia-lap` của chính Ntt.site; "sổ của VNPay" là
    collection `fake_gateway_txns` (`_id` = mã lệnh)."""

    def __init__(self, cfg: GatewayConfig, db: AsyncDatabase[Doc]) -> None:
        self.config = cfg
        self._db = db

    def pay_url(self, order: Doc) -> str:
        return f"/sinh-vien/hoc-phi/cong-gia-lap?ref={order['txnRef']}"

    async def query(self, order: Doc, now: datetime) -> QueryOutcome:
        record = await self._db["fake_gateway_txns"].find_one({"_id": order["txnRef"]})
        resp = fake_querydr_response(self.config.tmn_code, self.config.secret, order, record)
        return vnpay.querydr_outcome(resp, self.config.secret, self.config.tmn_code, order["txnRef"])


def gateway_for(cfg: GatewayConfig, db: AsyncDatabase[Doc]) -> PaymentGateway:
    return FakeGateway(cfg, db) if cfg.mode == "fake" else VnpayGateway(cfg)


def order_ttl(minutes: int) -> timedelta:
    return timedelta(minutes=minutes)
