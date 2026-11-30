"""SPIKE VNPay SANDBOX THẬT (Gđ 14, P3 — "cổng vào") — đo 7 mục [UNVERIFIED] của đặc tả bằng giao dịch thật.

Cần `VNPAY_TMN_CODE` + `VNPAY_HASH_SECRET` (+ tùy chọn `PAYMENT_RETURN_URL`, mặc định localhost) trong `.env.local`.
KHÔNG ghi DB, KHÔNG in bí mật. Lưu bản chụp (chuỗi trả về + 3 phản hồi querydr — có chữ ký, KHÔNG có bí mật; HMAC
không lộ khóa) vào `backend/tests/fixtures/vnpay-sandbox-capture.json` để kiểm lại về sau.

  uv run --directory backend python -m app.scripts.vnpay_spike                    # tương tác: 2 URL, trả thẻ, dán URL
  uv run --directory backend python -m app.scripts.vnpay_spike --verify-capture   # kiểm lại bản chụp (cổng P3)

Thẻ thử NCB: 9704198526191432198 · NGUYEN VAN A · 07/15 · OTP 123456.
"""

import asyncio
import json
import secrets
import sys
from datetime import UTC, datetime, timedelta
from typing import Any
from urllib.parse import urlsplit

import httpx

from app.core.config import REPO_ROOT, settings
from app.payments import vnpay
from app.payments.gateway import VnpayGateway
from app.payments.vnpay import GatewayConfig

CAPTURE = REPO_ROOT / "backend" / "tests" / "fixtures" / "vnpay-sandbox-capture.json"
AMOUNT = 10_000  # VNĐ — số nhỏ, trên trần tối thiểu


def _config() -> GatewayConfig:
    secret = settings.vnpay_hash_secret.get_secret_value()
    if not (settings.vnpay_tmn_code and secret):
        raise SystemExit("Thiếu VNPAY_TMN_CODE / VNPAY_HASH_SECRET trong .env.local — đăng ký merchant sandbox trước.")
    if secret == vnpay.TEST_VNPAY_SECRET:
        raise SystemExit("Đang là bí mật THỬ — spike cần bí mật sandbox THẬT.")
    return_url = settings.payment_return_url or "http://localhost:3000/sinh-vien/hoc-phi/ket-qua"
    return GatewayConfig(
        "vnpay",
        settings.vnpay_tmn_code,
        secret,
        settings.vnpay_pay_url,
        settings.vnpay_api_url,
        return_url,
        settings.vnpay_server_ip,
    )


def _order(now: datetime) -> dict[str, Any]:
    return {
        "txnRef": vnpay.new_txn_ref(now, secrets.token_bytes(8)),
        "amount": AMOUNT,
        "createDateVn": vnpay.vn_time(now),
        "expiresAt": now + timedelta(minutes=15),
        "ipAddr": "127.0.0.1",
        "orderInfo": "Nop hoc phi SPIKE SV 0000000000",
    }


def _describe(q: object) -> dict[str, Any]:
    if isinstance(q, vnpay.VerifiedResult):
        return {"verified": True, **q.__dict__, "kind": vnpay.classify_result(q)}
    return {"verified": False, "outcome": q}


async def _interactive() -> None:
    cfg = _config()
    gw = VnpayGateway(cfg)
    now = datetime.now(UTC)
    paid, abandoned = _order(now), _order(now)
    print("\n1) Mở URL sau, trả bằng thẻ thử NCB rồi CHÉP NGUYÊN URL trang trả về (kể cả khi localhost không mở được):")
    print(gw.pay_url(paid))
    print("\n2) Mở URL sau, dừng ở bước OTP rồi đóng tab (giao dịch BỎ DỞ):")
    print(gw.pay_url(abandoned))
    raw = (await asyncio.to_thread(input, "\nDán URL trả về của giao dịch 1: ")).strip()
    query = urlsplit(raw).query
    params = vnpay.parse_vnp_query(query) or {}
    result = vnpay.verify(params, cfg.secret, cfg.tmn_code)
    print("Chữ ký chuỗi trả về:", "ĐÚNG" if result else "SAI", "| khóa nhận được:", sorted(params))
    await asyncio.to_thread(input, "Nhấn Enter khi đã bỏ dở giao dịch 2 …")
    ghost = _order(now)
    responses: dict[str, Any] = {}
    for name, order in (("paid", paid), ("abandoned", abandoned), ("notFound", ghost)):
        body = vnpay.querydr_body(
            secret=cfg.secret,
            request_id=secrets.token_hex(16),
            tmn_code=cfg.tmn_code,
            txn_ref=order["txnRef"],
            transaction_date=order["createDateVn"],
            create_date=vnpay.vn_time(datetime.now(UTC)),
            ip_addr=cfg.server_ip,
            order_info=f"Kiem tra {order['txnRef']}",
        )

        async with httpx.AsyncClient(timeout=10) as client:
            data = (await client.post(cfg.api_url, json=body)).json()
        responses[name] = {"txnRef": order["txnRef"], "response": data}
        outcome = vnpay.querydr_outcome(data, cfg.secret, cfg.tmn_code, order["txnRef"])
        print(f"querydr {name}:", json.dumps(_describe(outcome), ensure_ascii=False, default=str))
        await asyncio.sleep(3)  # tránh 94 (gọi dồn)
    capture = {"tmnCode": cfg.tmn_code, "returnQuery": query, "paidAmount": AMOUNT, "querydr": responses}
    CAPTURE.write_text(json.dumps(capture, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"\nĐã lưu bản chụp: {CAPTURE} — ghi kết luận 7 mục [UNVERIFIED] vào docs/TASKS.md (T14.03).")


def _verify_capture() -> int:
    cfg = _config()
    cap = json.loads(CAPTURE.read_text(encoding="utf-8"))
    ok = True
    r = vnpay.verify(vnpay.parse_vnp_query(cap["returnQuery"]) or {}, cfg.secret, cfg.tmn_code)
    good = r is not None and r.amount == cap["paidAmount"] * 100 and vnpay.classify_result(r) == "success"
    print("chuỗi trả về:", "ĐẠT" if good else "LỖI")
    ok &= good
    expect = {"paid": "success", "abandoned": None, "notFound": "not_found"}
    for name, item in cap["querydr"].items():
        out = vnpay.querydr_outcome(item["response"], cfg.secret, cfg.tmn_code, item["txnRef"])
        if name == "paid":
            good = isinstance(out, vnpay.VerifiedResult) and vnpay.classify_result(out) == "success"
        elif name == "notFound":
            good = out == expect[name]
        else:
            good = out != "invalid"  # bỏ dở: chữ ký phản hồi phải kiểm ĐƯỢC (01/91 tùy VNPay — ghi kết luận)
        print(f"querydr {name}:", "ĐẠT" if good else "LỖI", json.dumps(_describe(out), ensure_ascii=False, default=str))
        ok &= good
    return 0 if ok else 1


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")  # type: ignore[union-attr]
    if "--verify-capture" in sys.argv:
        raise SystemExit(_verify_capture())
    asyncio.run(_interactive())


if __name__ == "__main__":
    main()
