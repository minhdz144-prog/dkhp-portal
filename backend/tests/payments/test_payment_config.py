"""T14.03 — cấu hình thanh toán (P-K1, P-K2), index có tên (RT8), testkit `payment-*` (K1, K2), seed (K3)."""

import hashlib
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from bson import ObjectId
from httpx import AsyncClient
from pydantic import SecretStr, ValidationError
from pymongo.asynchronous.database import AsyncDatabase

from app.core.config import Settings, effective_payment_provider, payment_gateway_config, payment_key_id
from app.core.db import Doc
from app.payments.vnpay import TEST_TMN_CODE, TEST_VNPAY_SECRET
from app.repositories.indexes import ensure_indexes
from app.scripts import payment_kit

REAL = "r" * 40


def make(**kw: Any) -> Settings:
    base: dict[str, Any] = {
        "mongodb_uri": "mongodb://x",
        "vercel_env": "",
        "payment_provider": "off",
        "vnpay_tmn_code": "",
        "vnpay_hash_secret": SecretStr(""),
        "payment_return_url": "",
    }
    return Settings(**{**base, **kw})  # type: ignore[arg-type]


# ---------------------------------------------------------------- P-K1


@pytest.mark.parametrize(
    "kw",
    [
        {"vnpay_pay_url": "https://evil.example/paymentv2/vpcpay.html"},
        {"vnpay_api_url": "http://sandbox.vnpayment.vn/merchant_webapi/api/transaction"},
        {"vnpay_pay_url": "https://sandbox.vnpaytest.vn.evil.example/paymentv2/vpcpay.html"},
        {"vnpay_pay_url": "https://pay.vnpaytest.vn/paymentv2/vpcpay.html"},
        {"vnpay_api_url": "http://sandbox.vnpaytest.vn/merchant_webapi/api/transaction"},
        {"payment_return_url": "https://ntt.example/khac"},
        {"payment_return_url": "https://ntt.example/sinh-vien/hoc-phi/ket-qua?x=1"},
        {"vercel_env": "preview", "payment_provider": "fake"},
        {"vercel_env": "production", "vnpay_hash_secret": SecretStr(TEST_VNPAY_SECRET)},
        {"vercel_env": "production", "vnpay_tmn_code": TEST_TMN_CODE},
        {"vercel_env": "production", "vnpay_hash_secret": SecretStr("ngan")},
        {"vercel_env": "production", "payment_return_url": "http://ntt.example/sinh-vien/hoc-phi/ket-qua"},
    ],
)
def test_pk1_rejects_unsafe_config(kw: dict[str, Any]) -> None:
    with pytest.raises(ValidationError):
        make(**kw)


@pytest.mark.parametrize("host", ["sandbox.vnpayment.vn", "sandbox.vnpaytest.vn"])
def test_pk1_accepts_both_vnpay_sandbox_hosts(host: str) -> None:
    """Spike 30/11: thư cấp mã merchant mới ghi `vnp_Url` ở sandbox.vnpaytest.vn, tài liệu vẫn ghi sandbox.vnpayment.vn
    → nhận CẢ 2 host sandbox của VNPay (đặt bằng VNPAY_PAY_URL / VNPAY_API_URL), mọi host khác vẫn bị chặn."""
    s = make(
        vnpay_pay_url=f"https://{host}/paymentv2/vpcpay.html",
        vnpay_api_url=f"https://{host}/merchant_webapi/api/transaction",
    )
    assert s.vnpay_pay_url.startswith(f"https://{host}/")


def test_pk1_effective_provider_and_secret_in_use() -> None:
    assert (
        effective_payment_provider(make(payment_provider="vnpay", vnpay_tmn_code="ABCD1234")) == "off"
    )  # thiếu bí mật
    full = make(
        payment_provider="vnpay",
        vnpay_tmn_code="ABCD1234",
        vnpay_hash_secret=SecretStr(REAL),
        payment_return_url="https://ntt.example/sinh-vien/hoc-phi/ket-qua",
    )
    assert effective_payment_provider(full) == "vnpay"
    cfg = payment_gateway_config(full)
    assert cfg is not None and cfg.secret == REAL and cfg.tmn_code == "ABCD1234"
    # `fake` LUÔN ký bằng bí mật THỬ — kể cả khi `.env.local` có bí mật thật
    fake = payment_gateway_config(
        make(payment_provider="fake", vnpay_tmn_code="ABCD1234", vnpay_hash_secret=SecretStr(REAL))
    )
    assert fake is not None and fake.secret == TEST_VNPAY_SECRET and fake.tmn_code == TEST_TMN_CODE
    # `off` vẫn KIỂM được kết quả + hỏi lại VNPay khi còn mã (quay lui không mất tiền)
    off = make(payment_provider="off", vnpay_tmn_code="ABCD1234", vnpay_hash_secret=SecretStr(REAL))
    assert payment_gateway_config(off) is None and payment_gateway_config(off, for_confirm=True) is not None
    assert payment_key_id(make()) == ""


# ---------------------------------------------------------------- P-K2


async def test_pk2_health_reports_mode_and_key_id(client: AsyncClient, anon_client: AsyncClient) -> None:
    data = (await client.get("/health")).json()["data"]
    expected = hashlib.sha256(f"NTT-PAY/1/key-id|{TEST_VNPAY_SECRET}".encode()).hexdigest()[:12]
    assert data["payment"] == "fake" and data["paymentKey"] == expected
    public = (await anon_client.get("/health")).json()["data"]
    assert "payment" not in public and "paymentKey" not in public


# ---------------------------------------------------------------- RT8 index


async def test_payment_indexes_have_names_and_options(db_test: AsyncDatabase[Doc]) -> None:
    await ensure_indexes(db_test)
    pay = await db_test["tuitionpayments"].index_information()
    for name in (
        "txnRef_unique",
        "student_semester",
        "semester_status",
        "one_pending_per_student_semester",
        "paid_transaction_no_unique",
    ):
        assert name in pay, name
    assert pay["txnRef_unique"]["unique"]
    assert pay["one_pending_per_student_semester"]["unique"]
    assert pay["one_pending_per_student_semester"]["partialFilterExpression"] == {"status": "pending"}
    assert pay["paid_transaction_no_unique"]["partialFilterExpression"]["status"] == "paid"
    refunds = await db_test["tuitionrefunds"].index_information()
    assert {"student_semester", "semester"} <= set(refunds)
    assert "semester_student" in await db_test["enrollments"].index_information()  # review L4


# ---------------------------------------------------------------- K1, K2 testkit


class Trap:
    """DB bẫy tên `dkhp_prod`: chạm collection nào là đỏ (chốt chặn phải chạy TRƯỚC mọi truy vấn)."""

    name = "dkhp_prod"

    def __getitem__(self, _: str) -> Any:
        raise AssertionError("testkit chạm DB không được phép")


@pytest.mark.parametrize("fn", ["payment_fixture", "payment_reset", "payment_undo"])
async def test_k1_testkit_refuses_other_databases(fn: str) -> None:
    with pytest.raises(SystemExit):
        await getattr(payment_kit, fn)(Trap(), tag="e2e")  # type: ignore[arg-type]


@pytest.fixture
async def kit_world(db_test: AsyncDatabase[Doc]) -> AsyncIterator[Doc]:
    """Học kỳ HIỆN TẠI có đơn giá + 3 SV mỗi người 2 lớp (mượn cờ hiện tại, trả lại sau)."""
    old = await db_test["semesters"].find({"isCurrent": True}, {"_id": 1}).to_list()
    await db_test["semesters"].update_many({"isCurrent": True}, {"$set": {"isCurrent": False}})
    start = datetime(2027, 2, 15, tzinfo=UTC)
    sem = {
        "_id": ObjectId(),
        "code": "ZZK-HK",
        "name": "HK testkit",
        "academicYear": "2026-2027",
        "term": 2,
        "minCredits": 0,
        "maxCredits": 25,
        "isCurrent": True,
        "startDate": start,
        "endDate": start + timedelta(days=100),
        "tuitionPerCredit": 1_000_000,
    }
    await db_test["semesters"].insert_one(sem)
    for i in range(3):
        sid = (
            await db_test["students"].insert_one(
                {
                    "userId": ObjectId(),
                    "studentCode": f"ZZK00000{i}",
                    "fullName": f"K{i}",
                    "majorId": ObjectId(),
                    "cohort": 2024,
                }
            )
        ).inserted_id
        for credits in (3, 2):
            await db_test["enrollments"].insert_one(
                {
                    "studentId": sid,
                    "semesterId": sem["_id"],
                    "classSectionId": ObjectId(),
                    "courseId": ObjectId(),
                    "credits": credits,
                }
            )
    yield sem
    await db_test["semesters"].update_one({"_id": sem["_id"]}, {"$set": {"isCurrent": False}})
    if old:
        await db_test["semesters"].update_one({"_id": old[0]["_id"]}, {"$set": {"isCurrent": True}})


async def test_k2_fixture_reset_undo_roundtrip(db_test: AsyncDatabase[Doc], kit_world: Doc) -> None:
    out = await payment_kit.payment_fixture(db_test, tag="zzk")
    codes = {out["pay"], out["credit"], out["review"]}
    assert codes == {"ZZK000000", "ZZK000001", "ZZK000002"}
    credit = await db_test["students"].find_one({"studentCode": out["credit"]})
    assert credit is not None
    paid = await db_test["tuitionpayments"].find_one({"studentId": credit["_id"], "status": "paid"})
    assert paid is not None and paid["amount"] == 5_000_000 + payment_kit.CREDIT_EXTRA

    # bẩn hóa: thêm lệnh, thông báo, bộ đếm → reset trả về trạng thái gốc
    pay = await db_test["students"].find_one({"studentCode": out["pay"]})
    assert pay is not None
    await db_test["tuitionpayments"].insert_one(
        {
            **{k: v for k, v in paid.items() if k not in ("_id", "txnRef", "gateway")},
            "studentId": pay["_id"],
            "txnRef": "HP261129ZZZZZZZZZZZZ",
            "status": "failed",
        }
    )
    await db_test["usage_counters"].insert_one({"_id": f"pay:create:{pay['userId']}:2026112910", "count": 9})
    again = await payment_kit.payment_reset(db_test, tag="zzk")
    assert again["reset"] is True and again["counters"] == 1
    assert await db_test["tuitionpayments"].count_documents({"studentId": pay["_id"]}) == 0
    assert await db_test["tuitionpayments"].count_documents({"studentId": credit["_id"], "status": "paid"}) == 1

    gone = await payment_kit.payment_undo(db_test, tag="zzk")
    assert gone["fixtures"] == 1
    assert await db_test["testkit_fixtures"].count_documents({"kind": "payment", "tag": "zzk"}) == 0
    assert await db_test["tuitionpayments"].count_documents({"studentId": credit["_id"]}) == 0
    assert (await payment_kit.payment_undo(db_test, tag="zzk"))["fixtures"] == 0  # chạy lại an toàn
