"""Cổng thanh toán GIẢ LẬP (Gđ 14, P3) — dựng ĐÚNG bộ tham số + chữ ký VNPay sẽ gửi (trả về/IPN) và phản hồi querydr
ĐỦ 15 trường, rồi KÝ bằng bí mật THỬ → đi qua CÙNG `vnpay.verify` / `vnpay.querydr_outcome` như VNPay thật. Hàm thuần.

Kết quả bấm trên trang giả lập: `success` (VNPay gọi IPN + đưa trình duyệt về) · `success_no_ipn` (như máy dev: không có
IPN, chỉ chuỗi trả về / querydr cứu được) · `cancel` (24 — SV hủy) · `insufficient` (51 — không đủ số dư).
"""

from typing import Literal

from app.core.db import Doc
from app.payments import vnpay

FakeOutcome = Literal["success", "success_no_ipn", "cancel", "insufficient"]

_CODES: dict[str, tuple[str, str]] = {  # outcome → (vnp_ResponseCode, vnp_TransactionStatus)
    "success": ("00", "00"),
    "success_no_ipn": ("00", "00"),
    "cancel": ("24", "02"),
    "insufficient": ("51", "02"),
}


def fake_result_params(tmn_code: str, secret: str, order: Doc, record: Doc) -> dict[str, str]:
    """Tham số trả về / IPN như VNPay gửi (đã giải mã) + `vnp_SecureHash`."""
    rc, ts = _CODES[record["outcome"]]
    params = {
        "vnp_Amount": str(int(order["amount"]) * 100),
        "vnp_BankCode": "NCB",
        "vnp_CardType": "ATM",
        "vnp_OrderInfo": order["orderInfo"],
        "vnp_PayDate": record["payDate"],
        "vnp_ResponseCode": rc,
        "vnp_TmnCode": tmn_code,
        "vnp_TransactionNo": record["transactionNo"] if ts == "00" else "0",  # VNPay ghi 0 cho giao dịch hủy
        "vnp_TransactionStatus": ts,
        "vnp_TxnRef": order["txnRef"],
    }
    return {**params, "vnp_SecureHash": vnpay.sign(secret, vnpay.canon(params))}


def fake_return_query(tmn_code: str, secret: str, order: Doc, record: Doc) -> str:
    """Chuỗi truy vấn VNPay gắn vào URL trả về (cùng nội dung IPN)."""
    params = fake_result_params(tmn_code, secret, order, record)
    return f"{vnpay.canon(params)}&vnp_SecureHash={params['vnp_SecureHash']}"


_RESPONSE_FIELDS = (
    "vnp_ResponseId", "vnp_Command", "vnp_ResponseCode", "vnp_Message", "vnp_TmnCode", "vnp_TxnRef", "vnp_Amount",
    "vnp_BankCode", "vnp_PayDate", "vnp_TransactionNo", "vnp_TransactionType", "vnp_TransactionStatus", "vnp_OrderInfo",
    "vnp_PromotionCode", "vnp_PromotionAmount",
)  # fmt: skip


def fake_querydr_response(tmn_code: str, secret: str, order: Doc, record: Doc | None) -> dict[str, object]:
    """Phản hồi querydr: chưa có giao dịch → `91`; có → `00` + trạng thái giao dịch theo kết quả đã bấm. Đã KÝ."""
    if record is None:
        resp: dict[str, object] = {
            "vnp_ResponseId": f"fake-{order['txnRef']}",
            "vnp_Command": "querydr",
            "vnp_ResponseCode": "91",
            "vnp_Message": "Transaction not found",
            "vnp_TmnCode": tmn_code,
            "vnp_TxnRef": order["txnRef"],
        }
    else:
        _, ts = _CODES[record["outcome"]]
        resp = {
            "vnp_ResponseId": f"fake-{order['txnRef']}",
            "vnp_Command": "querydr",
            "vnp_ResponseCode": "00",
            "vnp_Message": "QueryDR Success",
            "vnp_TmnCode": tmn_code,
            "vnp_TxnRef": order["txnRef"],
            "vnp_Amount": int(order["amount"]) * 100,
            "vnp_BankCode": "NCB",
            "vnp_PayDate": record["payDate"],
            "vnp_TransactionNo": int(record["transactionNo"]) if ts == "00" else 0,
            "vnp_TransactionType": "01",
            "vnp_TransactionStatus": ts,
            "vnp_OrderInfo": order["orderInfo"],
        }
    data = "|".join("" if resp.get(f) is None else str(resp[f]) for f in _RESPONSE_FIELDS)
    return {**resp, "vnp_SecureHash": vnpay.sign(secret, data)}
