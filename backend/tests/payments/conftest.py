"""Dữ liệu cho kiểm thử thanh toán (Gđ 14, P3). Mỗi test 1 học kỳ có đơn giá RIÊNG + 1 SV đăng nhập thật (cookie
phiên) có Enrollment → các test độc lập (không đụng lệnh chờ của nhau). Chế độ `fake` + bí mật THỬ do tấm chắn ở
`tests/conftest.py`.
"""

import itertools
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from bson import ObjectId
from httpx import AsyncClient
from pymongo.asynchronous.database import AsyncDatabase

from app.core.db import Doc
from app.payments import vnpay
from app.payments.vnpay import TEST_TMN_CODE, TEST_VNPAY_SECRET, VerifiedResult
from tests.support.auth import Api, login_as

PRICE = 1_000_000
_seq = itertools.count(1)


@dataclass
class Payer:
    db: AsyncDatabase[Doc]
    api: Api
    student_id: ObjectId
    semester_id: ObjectId
    semester_code: str
    student_code: str

    async def enroll(self, credits: int) -> None:
        n = next(_seq)
        await self.db["enrollments"].insert_one(
            {
                "studentId": self.student_id,
                "semesterId": self.semester_id,
                "classSectionId": ObjectId(),
                "courseId": ObjectId(),
                "credits": credits,
                "code": f"ZZP-{n}",
            }
        )

    async def balance(self) -> int:
        res = await self.api.call("GET", f"/me/tuition?semesterId={self.semester_id}")
        return int(res["data"]["ledger"]["balance"])

    async def create(self, expected: int | None = None) -> dict[str, Any]:
        amount = await self.balance() if expected is None else expected
        return await self.api.call(
            "POST", "/me/payments", {"semesterId": str(self.semester_id), "expectedAmount": amount}
        )

    async def order(self, txn_ref: str) -> Doc:
        doc = await self.db["tuitionpayments"].find_one({"txnRef": txn_ref})
        assert doc is not None
        return doc

    async def sync(self, txn_ref: str, return_query: str | None = None) -> dict[str, Any]:
        return await self.api.call("POST", f"/me/payments/{txn_ref}/sync", {"returnQuery": return_query})

    async def complete(self, txn_ref: str, outcome: str) -> dict[str, Any]:
        return await self.api.call("POST", f"/me/payments/fake/{txn_ref}/complete", {"outcome": outcome})

    async def audits(self, action: str, txn_ref: str) -> int:
        return await self.db["auditlogs"].count_documents({"action": action, "metadata.txnRef": txn_ref})


async def make_payer(
    client: AsyncClient, db: AsyncDatabase[Doc], credits: tuple[int, ...] = (3,), price: int = PRICE
) -> Payer:
    n = next(_seq)
    api = await login_as(client, db, "student")
    code = f"ZZP{n:07d}"
    sid = (
        await db["students"].insert_one(
            {
                "userId": api.oid,
                "studentCode": code,
                "fullName": f"SV thanh toán {n}",
                "majorId": ObjectId(),
                "cohort": 2024,
                "status": "dang-hoc",
                "enrollmentRevision": 0,
            }
        )
    ).inserted_id
    start = datetime(2027, 2, 15, tzinfo=UTC)
    sem_code = f"ZZP-HK-{n}"
    sem = (
        await db["semesters"].insert_one(
            {
                "code": sem_code,
                "name": f"HK thanh toán {n}",
                "academicYear": "2026-2027",
                "term": 2,
                "minCredits": 0,
                "maxCredits": 25,
                "isCurrent": False,
                "startDate": start,
                "endDate": start + timedelta(days=120),
                "tuitionPerCredit": price,
            }
        )
    ).inserted_id
    payer = Payer(db, api, sid, sem, sem_code, code)
    for c in credits:
        await payer.enroll(c)
    return payer


@pytest.fixture
async def payer(client: AsyncClient, db_test: AsyncDatabase[Doc]) -> Payer:
    return await make_payer(client, db_test)


def signed_result(
    order: Doc,
    *,
    rc: str = "00",
    ts: str = "00",
    amount: int | None = None,
    tmn: str = TEST_TMN_CODE,
    secret: str = TEST_VNPAY_SECRET,
    transaction_no: str | None = None,
) -> dict[str, str]:
    """Tham số trả về / IPN như VNPay gửi cho lệnh `order` (đã ký)."""
    params = {
        "vnp_Amount": str((order["amount"] if amount is None else amount) * 100),
        "vnp_BankCode": "NCB",
        "vnp_OrderInfo": order["orderInfo"],
        "vnp_PayDate": "20261129203015",
        "vnp_ResponseCode": rc,
        "vnp_TmnCode": tmn,
        "vnp_TransactionNo": transaction_no
        if transaction_no is not None
        else (str(next(_seq) + 70_000_000) if ts == "00" else "0"),
        "vnp_TransactionStatus": ts,
        "vnp_TxnRef": order["txnRef"],
    }
    return {**params, "vnp_SecureHash": vnpay.sign(secret, vnpay.canon(params))}


def as_query(params: dict[str, str]) -> str:
    return vnpay.canon(params) + "&vnp_SecureHash=" + params["vnp_SecureHash"]


def verified(order: Doc, **kw: Any) -> VerifiedResult:
    r = vnpay.verify(signed_result(order, **kw), TEST_VNPAY_SECRET, TEST_TMN_CODE)
    assert r is not None
    return r
