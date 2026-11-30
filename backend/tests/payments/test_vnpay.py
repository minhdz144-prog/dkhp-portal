"""T14.03 — `app/payments/vnpay.py` THUẦN (ký/kiểm VNPay 2.1.0). Không DB, không mạng, không đồng hồ.

Chuỗi chuẩn hóa viết TAY từ đặc tả (research mục 2): mọi `vnp_*` trừ 2 trường hash, bỏ giá trị rỗng, sắp theo tên,
`quote_plus(k)=quote_plus(v)` nối `&` (dấu cách = `+`), HMAC-SHA512 hex chữ thường. HMAC tính lại bằng `hmac` của thư
viện chuẩn ngay trong test (lưới phụ — cùng giả định). Đối chiếu THẬT là bản chụp sandbox
(`vnpay_spike --verify-capture`).
"""

import ast
import hashlib
import hmac
from datetime import UTC, datetime
from pathlib import Path
from urllib.parse import parse_qsl, urlsplit

import pytest

from app.payments import vnpay
from app.payments.vnpay import TEST_VNPAY_SECRET

SECRET = TEST_VNPAY_SECRET
TMN = "E2ETEST1"


def hmac512(data: str, secret: str = SECRET) -> str:
    return hmac.new(secret.encode(), data.encode("utf-8"), hashlib.sha512).hexdigest()


def signed(params: dict[str, str], secret: str = SECRET) -> dict[str, str]:
    """Tham số trả về/IPN như VNPay gửi (đã giải mã) + chữ ký đúng."""
    return {**params, "vnp_SecureHash": hmac512(vnpay.canon(params), secret)}


RESULT = {
    "vnp_Amount": "300000000",
    "vnp_BankCode": "NCB",
    "vnp_BankTranNo": "VNP14567890",
    "vnp_CardType": "ATM",
    "vnp_OrderInfo": "Nop hoc phi 2026 2027 HK2 SV 2451010003",
    "vnp_PayDate": "20261129203015",
    "vnp_ResponseCode": "00",
    "vnp_TmnCode": TMN,
    "vnp_TransactionNo": "14567890",
    "vnp_TransactionStatus": "00",
    "vnp_TxnRef": "HP261129K3Q7ZB2MXA4D",
}


# ---------------------------------------------------------------- P-V1 ký


def test_pv1_canon_uses_plus_and_encodes_reserved() -> None:
    params = {
        "vnp_ReturnUrl": "http://localhost:3000/sinh-vien/hoc-phi/ket-qua",
        "vnp_OrderInfo": "Nop hoc phi HK2",
        "vnp_Amount": "300000000",
        "vnp_BankCode": "",  # rỗng → bỏ
    }
    assert vnpay.canon(params) == (
        "vnp_Amount=300000000&vnp_OrderInfo=Nop+hoc+phi+HK2"
        "&vnp_ReturnUrl=http%3A%2F%2Flocalhost%3A3000%2Fsinh-vien%2Fhoc-phi%2Fket-qua"
    )


def test_pv1_sign_is_lowercase_hmac_sha512() -> None:
    data = "vnp_Amount=100&vnp_TxnRef=HP1"
    assert vnpay.sign(SECRET, data) == hmac512(data) and vnpay.sign(SECRET, data).islower()


def test_pv1_pay_url_sends_exactly_the_signed_string() -> None:
    params = {"vnp_Amount": "500000", "vnp_OrderInfo": "Nop hoc phi", "vnp_TxnRef": "HP261129AAAAAAAAAAAA"}
    url = vnpay.build_pay_url(vnpay.SANDBOX_PAY_URL, params, SECRET)
    base, _, query = url.partition("?")
    assert base == vnpay.SANDBOX_PAY_URL
    q, _, tail = query.rpartition("&vnp_SecureHash=")
    assert q == vnpay.canon(params) and tail == hmac512(q)
    assert "vnp_SecureHashType" not in url  # 2.1.0 KHÔNG gửi


# ---------------------------------------------------------------- P-V2 kiểm


def test_pv2_verify_accepts_signed_result() -> None:
    r = vnpay.verify(signed(RESULT), SECRET, TMN)
    assert r is not None
    got = (r.txn_ref, r.amount, r.response_code, r.transaction_status)
    assert got == ("HP261129K3Q7ZB2MXA4D", 300000000, "00", "00")
    assert r.transaction_no == "14567890" and r.bank_code == "NCB" and r.pay_date == "20261129203015"


def test_pv2_tampered_amount_fails() -> None:
    bad = {**signed(RESULT), "vnp_Amount": "1000"}
    assert vnpay.verify(bad, SECRET, TMN) is None


def test_pv2_foreign_param_hashtype_uppercase_and_blank_are_fine() -> None:
    p = signed(RESULT)
    assert vnpay.verify({**p, "utm_source": "x"}, SECRET, TMN) is not None  # khóa không `vnp_` bị bỏ
    assert vnpay.verify({**p, "vnp_SecureHashType": "HmacSHA512"}, SECRET, TMN) is not None
    assert vnpay.verify({**p, "vnp_SecureHash": p["vnp_SecureHash"].upper()}, SECRET, TMN) is not None
    blank = signed({**RESULT, "vnp_BankTranNo": ""})  # rỗng không vào chuỗi ký
    assert vnpay.verify(blank, SECRET, TMN) is not None


def test_pv2_wrong_secret_tmn_or_missing_fields() -> None:
    assert vnpay.verify(signed(RESULT, "khac" * 10), SECRET, TMN) is None
    assert vnpay.verify(signed({**RESULT, "vnp_TmnCode": "OTHER123"}), SECRET, TMN) is None
    assert vnpay.verify({k: v for k, v in signed(RESULT).items() if k != "vnp_SecureHash"}, SECRET, TMN) is None
    for field in ("vnp_TxnRef", "vnp_Amount", "vnp_ResponseCode"):
        assert vnpay.verify(signed({k: v for k, v in RESULT.items() if k != field}), SECRET, TMN) is None, field
    assert vnpay.verify(signed({**RESULT, "vnp_Amount": "12a"}), SECRET, TMN) is None


def test_pv2_result_is_built_from_the_verified_dict() -> None:
    """VerifiedResult chỉ lấy từ CHÍNH dict đã kiểm — không có trường nào ngoài chữ ký lọt vào."""
    r = vnpay.verify({**signed(RESULT), "txn_ref": "HPXXXX"}, SECRET, TMN)
    assert r is not None and r.txn_ref == RESULT["vnp_TxnRef"]


# ---------------------------------------------------------------- P-V2b tham số trùng


def _qs(params: dict[str, str]) -> str:
    return vnpay.canon(params) + "&vnp_SecureHash=" + params["vnp_SecureHash"]


def test_pv2b_parse_roundtrip() -> None:
    p = signed(RESULT)
    parsed = vnpay.parse_vnp_query("?" + _qs(p))
    assert parsed == {k: v for k, v in p.items() if v != ""}
    r = vnpay.verify(parsed or {}, SECRET, TMN)
    assert r is not None


@pytest.mark.parametrize(
    "raw",
    [
        "vnp_TxnRef=HPAAA&{q}",  # TxnRef lặp — bản ĐẦU khác bản được ký
        "{q}&vnp_TxnRef=HPAAA",  # TxnRef lặp — bản SAU
        "{q}&vnp_Amount=1",
        "x=1&{q}&x=2",  # khóa lạ lặp cũng bị chặn
        "{q}&" + "&".join(f"k{i}=1" for i in range(40)),  # > 40 trường
        "{q}&pad=" + "a" * 4200,  # > 4 KB
        "{q}&==&",  # cú pháp hỏng
        "",
    ],
)
def test_pv2b_duplicate_oversized_or_broken_query_is_rejected(raw: str) -> None:
    assert vnpay.parse_vnp_query(raw.format(q=_qs(signed(RESULT)))) is None


def test_pv2b_python_default_parser_would_be_fooled() -> None:
    """Lý do của chặn khóa lặp: dict(parse_qsl) giữ bản SAU, kiểm chữ ký thấy bản đó, còn đọc tuần tự lấy bản ĐẦU."""
    raw = "vnp_TxnRef=HPKHAC&" + _qs(signed(RESULT))
    pairs = parse_qsl(raw)
    assert dict(pairs)["vnp_TxnRef"] == RESULT["vnp_TxnRef"] and pairs[0] == ("vnp_TxnRef", "HPKHAC")


# ---------------------------------------------------------------- P-V3 querydr


def test_pv3_querydr_request_hash_is_pipe_joined_raw_values() -> None:
    body = vnpay.querydr_body(
        secret=SECRET,
        request_id="a" * 32,
        tmn_code=TMN,
        txn_ref="HP261129K3Q7ZB2MXA4D",
        transaction_date="20261129200000",
        create_date="20261129201000",
        ip_addr="127.0.0.1",
        order_info="Kiem tra HP261129K3Q7ZB2MXA4D",
    )
    data = "|".join(
        [
            "a" * 32,
            "2.1.0",
            "querydr",
            TMN,
            "HP261129K3Q7ZB2MXA4D",
            "20261129200000",
            "20261129201000",
            "127.0.0.1",
            "Kiem tra HP261129K3Q7ZB2MXA4D",
        ]
    )
    assert body["vnp_SecureHash"] == hmac512(data)
    assert body["vnp_Command"] == "querydr" and body["vnp_Version"] == "2.1.0"


QUERY_RESP: dict[str, object] = {
    "vnp_ResponseId": "r1",
    "vnp_Command": "querydr",
    "vnp_ResponseCode": "00",
    "vnp_Message": "QueryDR Success",
    "vnp_TmnCode": TMN,
    "vnp_TxnRef": "HP261129K3Q7ZB2MXA4D",
    "vnp_Amount": 300000000,  # số JSON → str()
    "vnp_BankCode": "NCB",
    "vnp_PayDate": "20261129203015",
    "vnp_TransactionNo": 14567890,
    "vnp_TransactionType": "01",
    "vnp_TransactionStatus": "00",
    "vnp_OrderInfo": "Nop hoc phi",
    # vnp_PromotionCode, vnp_PromotionAmount vắng → ""
}
RESP_FIELDS = [
    "vnp_ResponseId",
    "vnp_Command",
    "vnp_ResponseCode",
    "vnp_Message",
    "vnp_TmnCode",
    "vnp_TxnRef",
    "vnp_Amount",
    "vnp_BankCode",
    "vnp_PayDate",
    "vnp_TransactionNo",
    "vnp_TransactionType",
    "vnp_TransactionStatus",
    "vnp_OrderInfo",
    "vnp_PromotionCode",
    "vnp_PromotionAmount",
]


def signed_resp(resp: dict[str, object], secret: str = SECRET) -> dict[str, object]:
    data = "|".join("" if resp.get(f) is None else str(resp[f]) for f in RESP_FIELDS)
    return {**resp, "vnp_SecureHash": hmac512(data, secret)}


def test_pv3_querydr_response_verified() -> None:
    out = vnpay.querydr_outcome(signed_resp(QUERY_RESP), SECRET, TMN, "HP261129K3Q7ZB2MXA4D")
    assert isinstance(out, vnpay.VerifiedResult)
    assert out.amount == 300000000 and out.transaction_type == "01" and out.transaction_no == "14567890"


@pytest.mark.parametrize(
    ("change", "expected"),
    [
        ({"vnp_ResponseCode": "91", "vnp_TransactionStatus": ""}, "not_found"),
        ({"vnp_ResponseCode": "94"}, "retry"),
        ({"vnp_ResponseCode": "99"}, "retry"),
        ({"vnp_ResponseCode": "97"}, "invalid"),
    ],
)
def test_pv3_querydr_api_codes(change: dict[str, object], expected: str) -> None:
    ref = str(QUERY_RESP["vnp_TxnRef"])
    assert vnpay.querydr_outcome(signed_resp({**QUERY_RESP, **change}), SECRET, TMN, ref) == expected


def test_p_s5_querydr_bad_signature_txnref_or_tmn_is_invalid() -> None:
    ref = str(QUERY_RESP["vnp_TxnRef"])
    assert vnpay.querydr_outcome({**signed_resp(QUERY_RESP), "vnp_Amount": 1}, SECRET, TMN, ref) == "invalid"
    assert vnpay.querydr_outcome(signed_resp(QUERY_RESP, "x" * 40), SECRET, TMN, ref) == "invalid"
    assert vnpay.querydr_outcome(signed_resp(QUERY_RESP), SECRET, TMN, "HP261129ZZZZZZZZZZZZ") == "invalid"
    assert vnpay.querydr_outcome(signed_resp({**QUERY_RESP, "vnp_TmnCode": "OTHER123"}), SECRET, TMN, ref) == "invalid"
    assert vnpay.querydr_outcome("not a dict", SECRET, TMN, ref) == "invalid"  # type: ignore[arg-type]


def test_p_s5_querydr_refund_type_is_not_a_payment() -> None:
    refund = signed_resp({**QUERY_RESP, "vnp_TransactionType": "02"})
    out = vnpay.querydr_outcome(refund, SECRET, TMN, "HP261129K3Q7ZB2MXA4D")
    assert isinstance(out, vnpay.VerifiedResult) and vnpay.classify_result(out) == "review"


# ---------------------------------------------------------------- P-V4 phân loại


@pytest.mark.parametrize(
    ("rc", "ts", "kind"),
    [
        ("00", "00", "success"),
        ("24", "02", "failure"),
        ("11", "02", "failure"),
        ("11", "", "failure"),
        ("51", "02", "failure"),
        ("00", "07", "review"),
        ("07", "07", "review"),
        ("00", "04", "review"),
        ("00", "01", "unfinished"),
        ("00", "", "unfinished"),
    ],
)
def test_pv4_classify(rc: str, ts: str, kind: str) -> None:
    assert vnpay.classify(rc, ts) == kind


# ---------------------------------------------------------------- P-V5 nội dung + mã lệnh + thời gian


def test_pv5_order_info_ascii_only() -> None:
    s = vnpay.order_info("2026-2027-HK2", "2451010003")
    assert s == "Nop hoc phi 2026 2027 HK2 SV 2451010003"
    weird = vnpay.order_info("Học kỳ Đặc biệt <script>|&=", "ĐÀO1")
    assert all(c.isascii() and (c.isalnum() or c == " ") for c in weird) and "Hoc ky Dac biet" in weird
    assert len(vnpay.order_info("A" * 400, "B")) <= 255


def test_pv5_txn_ref_format_and_no_object_id() -> None:
    now = datetime(2026, 11, 29, 18, 30, tzinfo=UTC)  # 01:30 ngày 30/11 giờ VN
    ref = vnpay.new_txn_ref(now, bytes(range(8)))
    assert vnpay.TXN_REF_RE.fullmatch(ref) and ref.startswith("HP261130")
    assert not any(len(chunk) >= 24 for chunk in [ref])  # 20 ký tự, không thể chứa ObjectId 24 hex
    assert vnpay.new_txn_ref(now, b"\xff" * 8) != ref


def test_vn_time_is_gmt7() -> None:
    assert vnpay.vn_time(datetime(2026, 11, 29, 17, 5, 9, tzinfo=UTC)) == "20261130000509"


def test_ipn_reply_messages() -> None:
    assert vnpay.ipn_reply("00") == {"RspCode": "00", "Message": "Confirm Success"}
    assert vnpay.ipn_reply("99") == {"RspCode": "99", "Message": "Unknow error"}  # nguyên văn của VNPay


# ---------------------------------------------------------------- thuần


def test_module_is_pure() -> None:
    path = Path(vnpay.__file__)
    tree = ast.parse(path.read_text(encoding="utf-8"))
    allowed = {
        "__future__",
        "base64",
        "dataclasses",
        "datetime",
        "hashlib",
        "hmac",
        "re",
        "typing",
        "unicodedata",
        "urllib.parse",
        "collections.abc",
        "app.domain.datetime_vn",
    }
    for node in ast.walk(tree):
        names: list[str] = []
        if isinstance(node, ast.Import):
            names = [a.name for a in node.names]
        elif isinstance(node, ast.ImportFrom):
            names = [node.module or ""]
        for name in names:
            assert name in allowed, f"import {name}"
        if isinstance(node, ast.Attribute):
            assert node.attr not in {"now", "utcnow", "today", "token_bytes", "urandom"}, node.attr


def test_pay_url_is_sandbox_only() -> None:
    assert urlsplit(vnpay.SANDBOX_PAY_URL).hostname == "sandbox.vnpayment.vn"
    assert urlsplit(vnpay.SANDBOX_API_URL).hostname == "sandbox.vnpayment.vn"
    # Spike 30/11: thư cấp mã merchant mới dùng sandbox.vnpaytest.vn — chỉ thêm đúng host sandbox đó
    assert vnpay.SANDBOX_HOSTS == frozenset({"sandbox.vnpayment.vn", "sandbox.vnpaytest.vn"})


def test_review_l1_non_ascii_hash_is_rejected_not_crash() -> None:
    p = {**signed(RESULT), "vnp_SecureHash": "é" * 128}
    assert vnpay.verify(p, SECRET, TMN) is None
    assert (
        vnpay.querydr_outcome({**QUERY_RESP, "vnp_SecureHash": "é"}, SECRET, TMN, "HP261129K3Q7ZB2MXA4D") == "invalid"
    )


@pytest.mark.parametrize("tt", ["01", "1", 1, None])
def test_review_m4_transaction_type_variants_are_payment(tt: object) -> None:
    resp: dict[str, object] = {**QUERY_RESP, "vnp_TransactionType": tt}
    if tt is None:
        resp.pop("vnp_TransactionType")
    out = vnpay.querydr_outcome(signed_resp(resp), SECRET, TMN, "HP261129K3Q7ZB2MXA4D")
    assert isinstance(out, vnpay.VerifiedResult) and vnpay.classify_result(out) == "success"
