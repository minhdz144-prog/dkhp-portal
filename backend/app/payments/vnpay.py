"""VNPay 2.1.0 — ký / kiểm / phân loại kết quả. Lõi THUẦN (Gđ 14, P3): không DB, không mạng, không đồng hồ, không
sinh số ngẫu nhiên (thời điểm + byte ngẫu nhiên do nơi gọi truyền vào) → kiểm thử tất định, quét AST canh
(`test_module_is_pure`).

Đặc tả: `plans/261129-1829-hoc-phi-vnpay/research/researcher-01-vnpay-dac-ta.md` (mục 2 ký, 4 IPN, 5 querydr, 6 mã).
- Ký URL thanh toán: mọi `vnp_*` trừ `vnp_SecureHash`/`vnp_SecureHashType`, BỎ giá trị rỗng, sắp theo tên,
  `quote_plus(k)=quote_plus(v)` nối `&` (dấu cách = `+`), HMAC-SHA512 hex chữ thường; gửi ĐÚNG chuỗi đã ký.
- Kết quả trả về (trình duyệt) và IPN mang CÙNG bộ tham số + chữ ký (ADR 1): `verify` đúng ⇒ đó là lời VNPay, ai chuyển
  tới cũng vậy. `VerifiedResult` dựng TỪ CHÍNH dict đã kiểm.
- Tham số TRÙNG TÊN bị chặn ở `parse_vnp_query` (kiểm chữ ký thấy bản sau, đọc tuần tự thấy bản đầu → lừa "đã trả").
"""

import base64
import hashlib
import hmac
import re
import unicodedata
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime
from typing import Literal
from urllib.parse import parse_qsl, quote_plus

from app.domain.datetime_vn import VN_TZ

VERSION = "2.1.0"
SANDBOX_PAY_URL = "https://sandbox.vnpayment.vn/paymentv2/vpcpay.html"
SANDBOX_API_URL = "https://sandbox.vnpayment.vn/merchant_webapi/api/transaction"
SANDBOX_HOST = "sandbox.vnpayment.vn"
# Spike 30/11: thư cấp mã merchant mới ghi `vnp_Url` ở sandbox.vnpaytest.vn (tài liệu vẫn ghi sandbox.vnpayment.vn)
# → nhận CẢ 2 host sandbox của VNPay; chọn bằng VNPAY_PAY_URL / VNPAY_API_URL. Không có host production.
SANDBOX_HOSTS = frozenset({SANDBOX_HOST, "sandbox.vnpaytest.vn"})

# Bí mật THỬ cố định — chế độ `fake` (E2E, quay video, pytest) LUÔN ký bằng chuỗi này, không bao giờ bằng bí mật thật.
# Công khai trong mã nguồn ⇒ cấu hình chặn dùng nó trên Vercel (RT5).
TEST_VNPAY_SECRET = "NTTSITE-E2E-ONLY-vnpay-test-secret-0000000000000000"
TEST_TMN_CODE = "E2ETEST1"

TXN_REF_RE = re.compile(r"^HP[0-9]{6}[A-Z2-7]{12}$")
MAX_QUERY_BYTES = 4096
MAX_QUERY_FIELDS = 40
_HASH_FIELDS = ("vnp_SecureHash", "vnp_SecureHashType")
_QUERYDR_RESPONSE_FIELDS = (
    "vnp_ResponseId", "vnp_Command", "vnp_ResponseCode", "vnp_Message", "vnp_TmnCode", "vnp_TxnRef", "vnp_Amount",
    "vnp_BankCode", "vnp_PayDate", "vnp_TransactionNo", "vnp_TransactionType", "vnp_TransactionStatus", "vnp_OrderInfo",
    "vnp_PromotionCode", "vnp_PromotionAmount",
)  # fmt: skip

Kind = Literal["success", "failure", "review", "unfinished"]
QueryFailure = Literal["not_found", "retry", "invalid"]

IPN_MESSAGES = {
    "00": "Confirm Success",
    "01": "Order not found",
    "02": "Order already confirmed",
    "04": "invalid amount",
    "97": "Invalid signature",
    "99": "Unknow error",  # nguyên văn tài liệu VNPay (sai chính tả có chủ đích)
}


@dataclass(frozen=True)
class GatewayConfig:
    """Cấu hình cổng đang dùng — `fake` LUÔN mang `TEST_TMN_CODE` + `TEST_VNPAY_SECRET` (không bao giờ bí mật thật)."""

    mode: Literal["fake", "vnpay"]
    tmn_code: str
    secret: str
    pay_url: str
    api_url: str
    return_url: str
    server_ip: str


@dataclass(frozen=True)
class VerifiedResult:
    """Kết quả giao dịch MANG CHỮ KÝ VNPay hợp lệ. `amount` = giá trị thô của VNPay (VNĐ × 100)."""

    txn_ref: str
    amount: int
    tmn_code: str
    response_code: str
    transaction_status: str
    transaction_no: str
    bank_code: str
    pay_date: str
    transaction_type: str | None = None  # chỉ querydr có


def vn_time(dt: datetime) -> str:
    """`yyyyMMddHHmmss` theo GMT+7 (máy chủ chạy UTC)."""
    return dt.astimezone(VN_TZ).strftime("%Y%m%d%H%M%S")


def canon(params: Mapping[str, str]) -> str:
    items = sorted((k, v) for k, v in params.items() if v != "" and k not in _HASH_FIELDS)
    return "&".join(f"{quote_plus(k)}={quote_plus(v)}" for k, v in items)


def sign(secret: str, data: str) -> str:
    return hmac.new(secret.encode("utf-8"), data.encode("utf-8"), hashlib.sha512).hexdigest()


def build_pay_url(base: str, params: Mapping[str, str], secret: str) -> str:
    query = canon(params)
    return f"{base}?{query}&vnp_SecureHash={sign(secret, query)}"


def parse_vnp_query(raw: str) -> dict[str, str] | None:
    """Chuỗi truy vấn thô (trả về / IPN) → dict. Quá 4 KB / > 40 trường / sai cú pháp / tên rỗng / KHÓA NÀO LẶP (kể cả
    không `vnp_`) → None (không bao giờ ghi gì; IPN trả 97)."""
    raw = raw.removeprefix("?")
    if not raw or len(raw.encode("utf-8")) > MAX_QUERY_BYTES:
        return None
    try:
        pairs = parse_qsl(raw, keep_blank_values=True, strict_parsing=True, max_num_fields=MAX_QUERY_FIELDS)
    except ValueError:
        return None
    out: dict[str, str] = {}
    for key, value in pairs:
        if not key or key in out:
            return None
        out[key] = value
    return out


def _digits(value: str) -> int | None:
    return int(value) if value.isascii() and value.isdigit() else None


def verify(params: Mapping[str, str], secret: str, tmn_code: str) -> VerifiedResult | None:
    """Kiểm chữ ký kết quả trả về / IPN. Sai chữ ký, sai TmnCode, thiếu TxnRef/Amount/ResponseCode → None."""
    got = params.get("vnp_SecureHash", "").lower()
    data = {k: v for k, v in params.items() if k.startswith("vnp_") and k not in _HASH_FIELDS}
    if not got or not got.isascii() or not hmac.compare_digest(sign(secret, canon(data)), got):
        return None  # chữ ký có ký tự ngoài ASCII → sai (compare_digest ném TypeError — review L1)
    amount = _digits(data.get("vnp_Amount", ""))
    if data.get("vnp_TmnCode") != tmn_code or not data.get("vnp_TxnRef") or amount is None:
        return None
    if not data.get("vnp_ResponseCode"):
        return None
    return VerifiedResult(
        txn_ref=data["vnp_TxnRef"],
        amount=amount,
        tmn_code=data["vnp_TmnCode"],
        response_code=data["vnp_ResponseCode"],
        transaction_status=data.get("vnp_TransactionStatus", ""),
        transaction_no=data.get("vnp_TransactionNo", ""),
        bank_code=data.get("vnp_BankCode", ""),
        pay_date=data.get("vnp_PayDate", ""),
    )


def querydr_body(
    *,
    secret: str,
    request_id: str,
    tmn_code: str,
    txn_ref: str,
    transaction_date: str,
    create_date: str,
    ip_addr: str,
    order_info: str,
) -> dict[str, str]:
    """Thân POST querydr. Băm `|` trên giá trị THÔ (không URL-encode). `transaction_date` = `vnp_CreateDate` của
    lượt pay."""
    body = {
        "vnp_RequestId": request_id,
        "vnp_Version": VERSION,
        "vnp_Command": "querydr",
        "vnp_TmnCode": tmn_code,
        "vnp_TxnRef": txn_ref,
        "vnp_OrderInfo": order_info,
        "vnp_TransactionDate": transaction_date,
        "vnp_CreateDate": create_date,
        "vnp_IpAddr": ip_addr,
    }
    order = ("vnp_RequestId", "vnp_Version", "vnp_Command", "vnp_TmnCode", "vnp_TxnRef", "vnp_TransactionDate",
             "vnp_CreateDate", "vnp_IpAddr", "vnp_OrderInfo")  # fmt: skip
    return {**body, "vnp_SecureHash": sign(secret, "|".join(body[k] for k in order))}


def _str(value: object) -> str:
    return "" if value is None else str(value)


def querydr_outcome(resp: object, secret: str, tmn_code: str, txn_ref: str) -> VerifiedResult | QueryFailure:
    """Phản hồi querydr → kết quả ĐÃ KIỂM chữ ký, hoặc `not_found` (91) · `retry` (94, 99) · `invalid` (sai chữ ký,
    TxnRef/TmnCode khác, mã khác). `vnp_ResponseCode` là kết quả GỌI API; kết quả giao dịch ở
    `vnp_TransactionStatus`."""
    if not isinstance(resp, Mapping):
        return "invalid"
    data: Mapping[str, object] = resp  # pyright: ignore[reportUnknownVariableType]
    got = _str(data.get("vnp_SecureHash")).lower()
    expected = sign(secret, "|".join(_str(data.get(f)) for f in _QUERYDR_RESPONSE_FIELDS))
    if not got or not got.isascii() or not hmac.compare_digest(expected, got):
        return "invalid"
    if _str(data.get("vnp_TmnCode")) != tmn_code:
        return "invalid"
    code = _str(data.get("vnp_ResponseCode"))
    if code == "91":
        return "not_found"
    if code in ("94", "99"):
        return "retry"
    amount = _digits(_str(data.get("vnp_Amount")))
    if code != "00" or _str(data.get("vnp_TxnRef")) != txn_ref or amount is None:
        return "invalid"
    return VerifiedResult(
        txn_ref=txn_ref,
        amount=amount,
        tmn_code=tmn_code,
        response_code=code,
        transaction_status=_str(data.get("vnp_TransactionStatus")),
        transaction_no=_str(data.get("vnp_TransactionNo")),
        bank_code=_str(data.get("vnp_BankCode")),
        pay_date=_str(data.get("vnp_PayDate")),
        transaction_type=_str(data.get("vnp_TransactionType")),
    )


_REVIEW_STATUSES = frozenset({"04", "05", "06", "07", "09"})  # đảo (đã trừ tiền), hoàn tiền, nghi gian lận → đối soát


def classify(response_code: str, transaction_status: str, transaction_type: str | None = None) -> Kind:
    """Đã trả ⇔ `00`/`00` (và loại `01` ở querydr). `04`/`07`… → `review` (đã/đang bị trừ tiền — không tính đã thu,
    chặn trả tiếp). `01` hoặc chưa có trạng thái → `unfinished`. Còn lại (24 hủy, 11 hết hạn, 51 không đủ tiền…) →
    `failure`."""
    if transaction_status in _REVIEW_STATUSES or response_code == "07":
        return "review"
    if response_code == "00" and transaction_status == "00":
        # querydr: "01" = thanh toán; VNPay có thể trả số 1 hoặc bỏ trống → vẫn là thanh toán (review M4). Hoàn tiền →
        # đối soát
        return "success" if transaction_type in (None, "", "01", "1") else "review"
    if transaction_status == "01" or (response_code == "00" and transaction_status == ""):
        return "unfinished"
    return "failure"


def classify_result(r: VerifiedResult) -> Kind:
    return classify(r.response_code, r.transaction_status, r.transaction_type)


def ipn_reply(code: str) -> dict[str, str]:
    return {"RspCode": code, "Message": IPN_MESSAGES[code]}


def _ascii_words(text: str) -> str:
    plain = unicodedata.normalize("NFD", text.replace("đ", "d").replace("Đ", "D"))
    plain = "".join(c for c in plain if unicodedata.category(c) != "Mn")
    return " ".join(re.sub(r"[^A-Za-z0-9]+", " ", plain).split())


def order_info(semester_code: str, student_code: str) -> str:
    """Nội dung chuyển khoản: tiếng Việt KHÔNG dấu, chỉ `[A-Za-z0-9 ]` (≡ mọi cách URL-encode), ≤ 255 ký tự."""
    return f"Nop hoc phi {_ascii_words(semester_code)} SV {_ascii_words(student_code)}"[:255].rstrip()


def new_txn_ref(now: datetime, rand: bytes) -> str:
    """`HP` + yyMMdd (giờ VN) + 12 ký tự base32 A–Z2–7 từ byte ngẫu nhiên của nơi gọi — 20 ký tự, KHÔNG lộ ObjectId."""
    if len(rand) < 8:
        raise ValueError("cần ít nhất 8 byte ngẫu nhiên")
    tail = base64.b32encode(rand[:8]).decode("ascii")[:12]
    return f"HP{now.astimezone(VN_TZ).strftime('%y%m%d')}{tail}"
