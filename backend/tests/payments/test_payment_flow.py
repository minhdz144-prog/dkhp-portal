"""T14.03 — tạo lệnh (P-C*), xác nhận/IPN (P-I*), đồng bộ + cổng giả lập (P-S*). Chế độ `fake`, bí mật THỬ.

`confirm_payment` là nơi DUY NHẤT ghi `paid`; mọi kết quả MANG CHỮ KÝ hợp lệ (IPN, chuỗi trả về, querydr) đi qua
nó (ADR 1).
Lệnh chờ quá hạn luôn rời `pending`, tiền về muộn vẫn ghi (ADR 2).
"""

import asyncio
from datetime import UTC, datetime, timedelta
from typing import Any
from urllib.parse import parse_qsl, urlsplit

import pytest
from bson import ObjectId
from httpx import AsyncClient
from pymongo.asynchronous.database import AsyncDatabase
from pymongo.errors import PyMongoError

from app.core.config import settings
from app.core.db import Doc
from app.payments import vnpay
from app.payments.gateway import GatewayConfig, VnpayGateway
from app.payments.vnpay import TEST_TMN_CODE, TEST_VNPAY_SECRET, VerifiedResult
from app.services import payment_service as ps
from tests.payments.conftest import Payer, as_query, make_payer, signed_result, verified
from tests.support.auth import login_as

# ---------------------------------------------------------------- P-C tạo lệnh


async def test_pc1_guards(client: AsyncClient, db_test: AsyncDatabase[Doc], monkeypatch: pytest.MonkeyPatch) -> None:
    p = await make_payer(client, db_test)
    monkeypatch.setattr(settings, "payment_provider", "off")
    assert (await p.create())["code"] == "PAYMENT_DISABLED"
    monkeypatch.setattr(settings, "payment_provider", "fake")

    await db_test["semesters"].update_one({"_id": p.semester_id}, {"$unset": {"tuitionPerCredit": ""}})
    assert (await p.create(3_000_000))["code"] == "NOT_PUBLISHED"
    await db_test["semesters"].update_one({"_id": p.semester_id}, {"$set": {"tuitionPerCredit": 1_000}})
    assert (await p.create())["code"] == "AMOUNT_OUT_OF_RANGE"  # 3 TC × 1.000 đ = 3.000 đ < 5.000 đ
    await db_test["semesters"].update_one({"_id": p.semester_id}, {"$set": {"tuitionPerCredit": 1_000_000}})
    assert (await p.create(2_999_999))["code"] == "PREVIEW_STALE"

    empty = await make_payer(client, db_test, credits=())
    assert (await empty.create(0))["code"] == "NOTHING_TO_PAY"

    review = await make_payer(client, db_test)
    first = await review.create()
    await db_test["tuitionpayments"].update_one({"txnRef": first["data"]["txnRef"]}, {"$set": {"status": "review"}})
    assert (await review.create())["code"] == "REVIEW_PENDING"


async def test_pc1_rate_limit(payer: Payer, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "payment_creates_per_hour", 3)
    for _ in range(3):
        assert (await payer.create())["ok"]
    assert (await payer.create())["code"] == "RATE_LIMITED"


async def test_pc2_order_amount_is_server_balance(payer: Payer) -> None:
    res = await payer.create()
    assert res["ok"], res
    d = res["data"]
    assert d["amount"] == 3_000_000 and vnpay.TXN_REF_RE.fullmatch(d["txnRef"])
    assert d["payUrl"] == f"/sinh-vien/hoc-phi/cong-gia-lap?ref={d['txnRef']}"
    order = await payer.order(d["txnRef"])
    assert order["status"] == "pending" and order["provider"] == "fake" and order["amount"] == 3_000_000
    assert order["expiresAt"] - order["createdAt"] == timedelta(minutes=15)
    assert order["orderInfo"] == f"Nop hoc phi ZZP HK {payer.semester_code.split('-')[-1]} SV {payer.student_code}"
    assert await payer.audits("payment.create", d["txnRef"]) == 1


def test_pc2_vnpay_url_uses_configured_return_url() -> None:
    cfg = GatewayConfig(
        "vnpay",
        "ABCD1234",
        "s" * 40,
        vnpay.SANDBOX_PAY_URL,
        vnpay.SANDBOX_API_URL,
        "https://ntt.example/sinh-vien/hoc-phi/ket-qua",
        "10.0.0.1",
    )
    created = datetime(2026, 11, 29, 13, 0, tzinfo=UTC)
    order = {
        "txnRef": "HP261129AAAAAAAAAAAA",
        "amount": 3_000_000,
        "createDateVn": vnpay.vn_time(created),
        "expiresAt": created + timedelta(minutes=15),
        "ipAddr": "203.0.113.9",
        "orderInfo": "Nop hoc phi",
    }
    url = VnpayGateway(cfg).pay_url(order)
    assert urlsplit(url).hostname == "sandbox.vnpayment.vn"
    q = dict(parse_qsl(urlsplit(url).query))
    assert q["vnp_Amount"] == "300000000" and q["vnp_ReturnUrl"] == cfg.return_url
    assert q["vnp_CreateDate"] == "20261129200000" and q["vnp_ExpireDate"] == "20261129201500"
    assert q["vnp_IpAddr"] == "203.0.113.9" and q["vnp_Version"] == "2.1.0" and "vnp_SecureHashType" not in q
    assert vnpay.verify({**q, "vnp_ResponseCode": "00"}, cfg.secret, cfg.tmn_code) is None  # thêm trường → sai chữ ký
    unsigned = {k: v for k, v in q.items() if k != "vnp_SecureHash"}
    assert q["vnp_SecureHash"] == vnpay.sign(cfg.secret, vnpay.canon(unsigned))


async def test_pc3_two_tabs_one_order(payer: Payer) -> None:
    a, b = await asyncio.gather(payer.create(), payer.create())
    assert a["ok"] and b["ok"], (a, b)
    assert a["data"]["txnRef"] == b["data"]["txnRef"]
    assert await payer.db["tuitionpayments"].count_documents({"studentId": payer.student_id}) == 1


async def test_pc4_existing_pending(payer: Payer, client: AsyncClient, db_test: AsyncDatabase[Doc]) -> None:
    first = (await payer.create())["data"]
    again = await payer.create()
    assert again["ok"] and again["data"]["txnRef"] == first["txnRef"]  # cùng số tiền → trả lại lệnh cũ
    await payer.enroll(2)  # số dư đổi
    stale = await payer.create(5_000_000)
    assert stale["code"] == "PENDING_EXISTS" and "expiresAt" in stale["data"]  # KHÔNG cấp URL cũ cho số tiền cũ

    other = await make_payer(client, db_test)
    o = (await other.create())["data"]
    assert (await other.complete(o["txnRef"], "success_no_ipn"))["ok"]  # VNPay đã trừ tiền, chưa ai báo
    await db_test["tuitionpayments"].update_one({"txnRef": o["txnRef"]}, {"$set": {"lastQueryAt": None}})
    res = await other.create(3_000_000)
    assert res["code"] == "NOTHING_TO_PAY"  # querydr báo đã trả
    assert (await other.order(o["txnRef"]))["status"] == "paid"


class StubGateway:
    """Cổng giả trả kết quả querydr định sẵn (đếm số lần hỏi)."""

    def __init__(self, outcome: Any) -> None:
        self.outcome = outcome
        self.calls = 0
        self.config = GatewayConfig("fake", TEST_TMN_CODE, TEST_VNPAY_SECRET, "", "", "", "")

    def pay_url(self, order: Doc) -> str:
        return "/x"

    async def query(self, order: Doc, now: datetime) -> Any:
        self.calls += 1
        return self.outcome(order) if callable(self.outcome) else self.outcome


@pytest.mark.parametrize(
    ("outcome", "final"),
    [
        (lambda o: verified(o), "paid"),
        (lambda o: verified(o, rc="00", ts="01"), "expired"),  # bỏ dở ở bước OTP
        ("not_found", "expired"),
        ("retry", "expired"),  # 94 / lỗi mạng
        ("invalid", "expired"),  # sai chữ ký
    ],
)
async def test_pc5_stale_order_always_leaves_pending(payer: Payer, outcome: Any, final: str) -> None:
    d = (await payer.create())["data"]
    order = await payer.order(d["txnRef"])
    later = order["expiresAt"] + timedelta(minutes=6)
    gw = StubGateway(outcome)
    out = await ps.expire_if_stale(payer.db, gw, order, later)  # type: ignore[arg-type]
    assert out["status"] == final and gw.calls == 1
    if final == "expired":
        assert await payer.audits("payment.expire", d["txnRef"]) == 1
        # rời pending → tạo lệnh mới được (không PENDING_EXISTS)
        again = await payer.create()
        assert again["ok"] and again["data"]["txnRef"] != d["txnRef"]


async def test_pc5_not_yet_stale_is_untouched(payer: Payer) -> None:
    d = (await payer.create())["data"]
    order = await payer.order(d["txnRef"])
    gw = StubGateway("not_found")
    out = await ps.expire_if_stale(payer.db, gw, order, order["expiresAt"] + timedelta(minutes=4))  # type: ignore[arg-type]
    assert out["status"] == "pending" and gw.calls == 0


# ---------------------------------------------------------------- P-I IPN


async def test_pi0_ipn_needs_internal_key(anon_client: AsyncClient) -> None:
    res = await anon_client.post("/payments/vnpay/ipn", json={"query": "x=1"})
    assert res.status_code == 403


class Bomb:
    def __getattr__(self, name: str) -> Any:
        raise AssertionError(f"IPN chạm DB trước khi kiểm chữ ký: {name}")

    def __getitem__(self, name: str) -> Any:
        raise AssertionError(f"IPN chạm DB trước khi kiểm chữ ký: {name}")


async def test_pi1_bad_signature_never_touches_db(payer: Payer) -> None:
    d = (await payer.create())["data"]
    order = await payer.order(d["txnRef"])
    good = signed_result(order)
    now = datetime.now(UTC)
    for raw in (
        as_query({**good, "vnp_Amount": "1"}),  # sửa số tiền
        as_query(signed_result(order, secret="khac" * 10)),
        as_query(signed_result(order, tmn="OTHER123")),
        "vnp_TxnRef=HPKHAC&" + as_query(good),  # tham số trùng
        "",
    ):
        assert await ps.handle_ipn(Bomb(), raw, now) == {"RspCode": "97", "Message": "Invalid signature"}  # type: ignore[arg-type]
    assert (
        await payer.db["auditlogs"].count_documents(
            {"metadata.txnRef": d["txnRef"], "action": {"$ne": "payment.create"}}
        )
        == 0
    )


async def test_pi2_unknown_order(payer: Payer) -> None:
    ghost = {"txnRef": "HP261129ZZZZZZZZZZZZ", "amount": 1000, "orderInfo": "x"}
    res = await ps.handle_ipn(payer.db, as_query(signed_result(ghost)), datetime.now(UTC))
    assert res["RspCode"] == "01"


async def test_pi3_amount_mismatch_is_review_once(payer: Payer) -> None:
    d = (await payer.create())["data"]
    order = await payer.order(d["txnRef"])
    raw = as_query(signed_result(order, amount=1_000))
    for _ in range(3):
        assert (await ps.handle_ipn(payer.db, raw, datetime.now(UTC)))["RspCode"] == "04"
    after = await payer.order(d["txnRef"])
    assert after["status"] == "review" and after.get("paidAt") is None
    assert await payer.audits("payment.review", d["txnRef"]) == 1
    assert await payer.balance() == 3_000_000  # không tính đã thu


async def test_pi4_success_then_replays(payer: Payer) -> None:
    d = (await payer.create())["data"]
    order = await payer.order(d["txnRef"])
    raw = as_query(signed_result(order))
    assert (await ps.handle_ipn(payer.db, raw, datetime.now(UTC))) == {"RspCode": "00", "Message": "Confirm Success"}
    assert (await ps.handle_ipn(payer.db, raw, datetime.now(UTC)))["RspCode"] == "02"
    replay = await payer.sync(d["txnRef"], raw)  # gửi lại CHUỖI TRẢ VỀ của chính lệnh đó
    assert replay["data"]["status"] == "paid" and replay["data"]["returnVerified"] is True
    paid = await payer.order(d["txnRef"])
    assert paid["confirmedBy"] == "ipn-endpoint" and paid["late"] is False and paid["gateway"]["transactionNo"]
    assert await payer.balance() == 0
    assert await payer.audits("payment.paid", d["txnRef"]) == 1
    notes = await payer.db["notifications"].find({"userId": payer.api.oid, "type": "payment.paid"}).to_list()
    assert (
        len(notes) == 1
        and notes[0]["title"] == "Đã nhận học phí 3.000.000 đ"
        and notes[0]["href"] == "/sinh-vien/hoc-phi"
    )


async def test_pi5_failures_with_zero_transaction_no(client: AsyncClient, db_test: AsyncDatabase[Doc]) -> None:
    for _ in range(2):
        p = await make_payer(client, db_test)
        d = (await p.create())["data"]
        raw = as_query(signed_result(await p.order(d["txnRef"]), rc="24", ts="02", transaction_no="0"))
        assert (await ps.handle_ipn(db_test, raw, datetime.now(UTC)))["RspCode"] == "00"
        assert (await p.order(d["txnRef"]))["status"] == "failed"


async def test_pi6_late_success_on_expired_order(payer: Payer) -> None:
    d = (await payer.create())["data"]
    await payer.db["tuitionpayments"].update_one({"txnRef": d["txnRef"]}, {"$set": {"status": "expired"}})
    raw = as_query(signed_result(await payer.order(d["txnRef"])))
    assert (await ps.handle_ipn(payer.db, raw, datetime.now(UTC)))["RspCode"] == "00"
    o = await payer.order(d["txnRef"])
    assert o["status"] == "paid" and o["late"] is True
    # SV đã trả bằng lệnh khác → thừa
    await payer.db["tuitionpayments"].insert_one(
        {
            **{k: v for k, v in o.items() if k not in ("_id", "txnRef", "gateway")},
            "_id": ObjectId(),
            "txnRef": "HP261129BBBBBBBBBBBB",
            "status": "paid",
            "late": False,
        }
    )
    assert await payer.balance() == -3_000_000


async def test_pi7_ipn_return_and_query_race_one_paid(payer: Payer) -> None:
    d = (await payer.create())["data"]
    assert (await payer.complete(d["txnRef"], "success_no_ipn"))["ok"]
    order = await payer.order(d["txnRef"])
    await payer.db["tuitionpayments"].update_one({"_id": order["_id"]}, {"$set": {"lastQueryAt": None}})
    rec = await payer.db["fake_gateway_txns"].find_one({"_id": d["txnRef"]})
    assert rec is not None
    raw = as_query(signed_result(order, transaction_no=rec["transactionNo"]))
    results = await asyncio.gather(
        ps.handle_ipn(payer.db, raw, datetime.now(UTC)), payer.sync(d["txnRef"], raw), payer.sync(d["txnRef"])
    )
    assert (await payer.order(d["txnRef"]))["status"] == "paid"
    assert await payer.audits("payment.paid", d["txnRef"]) == 1
    assert await payer.db["notifications"].count_documents({"userId": payer.api.oid, "type": "payment.paid"}) == 1
    assert results[0]["RspCode"] in ("00", "02")


async def test_pi8_db_error_answers_99_and_stays_pending(payer: Payer, monkeypatch: pytest.MonkeyPatch) -> None:
    d = (await payer.create())["data"]
    raw = as_query(signed_result(await payer.order(d["txnRef"])))

    async def boom(_fn: Any) -> Any:
        raise PyMongoError("tiêm lỗi")

    monkeypatch.setattr(ps, "with_transaction", boom)
    assert (await ps.handle_ipn(payer.db, raw, datetime.now(UTC)))["RspCode"] == "99"
    monkeypatch.undo()
    assert (await payer.order(d["txnRef"]))["status"] == "pending"


# ---------------------------------------------------------------- P-S đồng bộ + cổng giả lập


async def test_ps1_other_student_cannot_touch_order(payer: Payer, client: AsyncClient) -> None:
    d = (await payer.create())["data"]
    b = await login_as(client, payer.db, "student")
    await payer.db["students"].insert_one(
        {"userId": b.oid, "studentCode": "ZZP9999999", "fullName": "B", "majorId": ObjectId(), "cohort": 2024}
    )
    ref = d["txnRef"]
    assert (await b.call("POST", f"/me/payments/{ref}/sync", {"returnQuery": None}))["code"] == "NOT_FOUND"
    assert (await b.call("GET", f"/me/payments/fake/{ref}"))["code"] == "NOT_FOUND"
    assert (await b.call("POST", f"/me/payments/fake/{ref}/complete", {"outcome": "success"}))["code"] == "NOT_FOUND"
    assert (await payer.order(ref))["status"] == "pending"
    assert await payer.db["fake_gateway_txns"].count_documents({"_id": ref}) == 0


async def test_ps1b_fake_only_in_fake_mode_and_fake_orders(payer: Payer, monkeypatch: pytest.MonkeyPatch) -> None:
    d = (await payer.create())["data"]
    await payer.db["tuitionpayments"].update_one({"txnRef": d["txnRef"]}, {"$set": {"provider": "vnpay"}})
    assert (await payer.complete(d["txnRef"], "success"))["code"] == "NOT_FOUND"
    await payer.db["tuitionpayments"].update_one({"txnRef": d["txnRef"]}, {"$set": {"provider": "fake"}})
    monkeypatch.setattr(settings, "payment_provider", "off")
    assert (await payer.complete(d["txnRef"], "success"))["code"] == "NOT_FOUND"
    assert (await payer.api.call("GET", f"/me/payments/fake/{d['txnRef']}"))["code"] == "NOT_FOUND"


async def test_ps2_tampered_return_is_not_trusted(payer: Payer) -> None:
    d = (await payer.create())["data"]
    order = await payer.order(d["txnRef"])
    forged = {**signed_result(order), "vnp_SecureHash": "0" * 128}
    res = await payer.sync(d["txnRef"], as_query(forged))
    assert res["data"]["returnVerified"] is False and res["data"]["status"] == "pending"  # querydr: chưa có giao dịch


async def test_ps3_return_signature_or_query_completes_payment(
    client: AsyncClient, db_test: AsyncDatabase[Doc]
) -> None:
    a = await make_payer(client, db_test)
    da = (await a.create())["data"]
    ret = (await a.complete(da["txnRef"], "success_no_ipn"))["data"]["returnQuery"]
    assert (await a.order(da["txnRef"]))["status"] == "pending"  # không có IPN
    res = await a.sync(da["txnRef"], ret)
    assert res["data"]["status"] == "paid" and (await a.order(da["txnRef"]))["confirmedBy"] == "return"

    b = await make_payer(client, db_test)
    db_ = (await b.create())["data"]
    await b.complete(db_["txnRef"], "success_no_ipn")
    res = await b.sync(db_["txnRef"])  # không mang chuỗi trả về → hỏi VNPay
    assert res["data"]["status"] == "paid" and (await b.order(db_["txnRef"]))["confirmedBy"] == "query"


async def test_ps3_cancel_outcome(payer: Payer) -> None:
    d = (await payer.create())["data"]
    ret = (await payer.complete(d["txnRef"], "cancel"))["data"]["returnQuery"]
    res = await payer.sync(d["txnRef"], ret)
    assert res["data"]["status"] == "failed" and res["data"]["message"] == "Bạn đã hủy giao dịch."
    again = await payer.create()
    assert again["ok"] and again["data"]["txnRef"] != d["txnRef"]


async def test_ps4_query_spacing_and_hourly_cap(payer: Payer, monkeypatch: pytest.MonkeyPatch) -> None:
    from app.payments.gateway import FakeGateway

    calls = 0
    real = FakeGateway.query

    async def counted(self: FakeGateway, order: Doc, now: datetime) -> Any:
        nonlocal calls
        calls += 1
        return await real(self, order, now)

    monkeypatch.setattr(FakeGateway, "query", counted)
    d = (await payer.create())["data"]
    await asyncio.gather(*(payer.sync(d["txnRef"]) for _ in range(5)))
    assert calls == 1  # ≤ 1 querydr / 3 s / lệnh

    monkeypatch.setattr(settings, "payment_queries_per_hour", 1)
    await payer.db["tuitionpayments"].update_one({"txnRef": d["txnRef"]}, {"$set": {"lastQueryAt": None}})
    await payer.sync(d["txnRef"])
    assert calls == 1  # đã dùng hết 1 lượt/giờ → không hỏi, trả trạng thái hiện có


async def test_p_s5_query_with_foreign_signature_never_pays(payer: Payer, monkeypatch: pytest.MonkeyPatch) -> None:
    from app.payments.gateway import FakeGateway

    async def forged(self: FakeGateway, order: Doc, now: datetime) -> Any:
        r = vnpay.querydr_outcome(
            {"vnp_ResponseCode": "00", "vnp_TxnRef": order["txnRef"]}, TEST_VNPAY_SECRET, TEST_TMN_CODE, order["txnRef"]
        )
        return r

    monkeypatch.setattr(FakeGateway, "query", forged)
    d = (await payer.create())["data"]
    await payer.sync(d["txnRef"])
    assert (await payer.order(d["txnRef"]))["status"] == "pending"


def test_verified_result_type() -> None:
    assert VerifiedResult.__dataclass_params__.frozen  # type: ignore[attr-defined]


# ---------------------------------------------------------------- sửa theo review P3 (30/11)


async def test_review_m1_off_mode_still_asks_vnpay(payer: Payer, monkeypatch: pytest.MonkeyPatch) -> None:
    """M1: quay lui `off` (tắt TẠO lệnh) mà lệnh cũ quá hạn → VẪN querydr trước khi cho hết hạn."""
    d = (await payer.create())["data"]
    order = await payer.order(d["txnRef"])
    later = order["expiresAt"] + timedelta(minutes=6)
    gw = StubGateway(lambda o: verified(o))
    monkeypatch.setattr(settings, "payment_provider", "off")
    monkeypatch.setattr(ps, "gateway_for", lambda cfg, db: gw)
    res = await ps.sync_payment(payer.db, payer.api.actor, d["txnRef"], None, later)
    assert res["data"]["status"] == "paid" and gw.calls == 1
    tuition = await payer.api.call("GET", f"/me/tuition?semesterId={payer.semester_id}")
    assert tuition["data"]["payment"]["mode"] == "off"


async def test_review_m1_off_mode_pending_is_not_resumable(payer: Payer, monkeypatch: pytest.MonkeyPatch) -> None:
    d = (await payer.create())["data"]
    monkeypatch.setattr(settings, "payment_provider", "off")
    pending = (await payer.api.call("GET", f"/me/tuition?semesterId={payer.semester_id}"))["data"]["payment"]["pending"]
    assert pending["txnRef"] == d["txnRef"] and pending["resumable"] is False and pending["payUrl"] == ""


async def test_review_m2_price_changed_between_balance_and_insert(
    payer: Payer, monkeypatch: pytest.MonkeyPatch
) -> None:
    """M2 (write skew): PĐT đổi đơn giá giữa lúc tính số dư và lúc chèn lệnh → PREVIEW_STALE, không lệnh nào."""
    real = ps._balance  # pyright: ignore[reportPrivateUsage]

    async def then_change_price(db: Any, semester: Doc, student_id: Any) -> Doc:
        book = await real(db, semester, student_id)
        await db["semesters"].update_one({"_id": semester["_id"]}, {"$set": {"tuitionPerCredit": 1_100_000}})
        return book

    monkeypatch.setattr(ps, "_balance", then_change_price)
    res = await payer.create(3_000_000)
    assert res["code"] == "PREVIEW_STALE", res
    assert await payer.db["tuitionpayments"].count_documents({"studentId": payer.student_id}) == 0


async def test_review_l2_old_review_order_still_blocks_button(payer: Payer) -> None:
    """L2: cờ đối soát không chỉ xét 20 lệnh gần nhất."""
    first = (await payer.create())["data"]
    await payer.db["tuitionpayments"].update_one(
        {"txnRef": first["txnRef"]}, {"$set": {"status": "review", "createdAt": datetime(2026, 1, 1, tzinfo=UTC)}}
    )
    base = await payer.order(first["txnRef"])
    for i in range(21):
        await payer.db["tuitionpayments"].insert_one(
            {
                **{k: v for k, v in base.items() if k not in ("_id", "txnRef")},
                "_id": ObjectId(),
                "status": "failed",
                "txnRef": f"HP261129{'A' * 10}{i:02d}"[:20],
                "createdAt": datetime.now(UTC),
            }
        )
    data = (await payer.api.call("GET", f"/me/tuition?semesterId={payer.semester_id}"))["data"]
    assert data["payment"]["review"] is True
