"""T14.03 — sổ thu/hoàn (Gđ 14, P3): hợp 3 tập khóa (L1b), hoàn tay về đúng nguồn (L3, C1, C2), khóa đơn giá (L4), chặn
xóa học kỳ (L8), lọc "Cần đối soát" (R1), mục học phí trong "Tải dữ liệu của tôi" (L9).

Hoàn tay ghi `$inc students.enrollmentRevision` ĐẦU TIÊN trong transaction — khóa theo SV DÙNG CHUNG với đăng ký/hủy
→ 2 lần
hoàn / hoàn × đăng ký thêm lớp được tuần tự hóa (không hoàn quá phần thừa trong cùng 1 ảnh chụp).
"""

import asyncio
import json
import re
import secrets
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from bson import ObjectId
from httpx import AsyncClient
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.database import AsyncDatabase

from app.core.db import Doc, with_transaction
from app.payments import vnpay
from app.schemas.admin import TuitionRefundInput
from app.services import export_service, tuition_service
from tests.admin.conftest import Api
from tests.payments.conftest import Payer, make_payer


async def paid_order(p: Payer, amount: int, status: str = "paid", **extra: Any) -> str:
    n = ObjectId()
    ref = vnpay.new_txn_ref(datetime.now(UTC), secrets.token_bytes(8))
    now = datetime.now(UTC)
    doc = {
        "txnRef": ref,
        "studentId": p.student_id,
        "userId": p.api.oid,
        "studentCode": p.student_code,
        "semesterId": p.semester_id,
        "semesterCode": p.semester_code,
        "amount": amount,
        "provider": "testkit",
        "status": status,
        "createDateVn": "20261129120000",
        "expiresAt": now + timedelta(minutes=15),
        "ipAddr": "127.0.0.1",
        "orderInfo": "Nop hoc phi",
        "createdAt": now,
        "updatedAt": now,
        **(
            {"paidAt": now, "gateway": {"transactionNo": str(int(str(n)[-6:], 16)), "bankCode": "NCB"}}
            if status == "paid"
            else {}
        ),
        **extra,
    }
    await p.db["tuitionpayments"].insert_one(doc)
    return ref


async def refund(admin: Api, p: Payer, amount: int, note: str = "Đã chuyển khoản hoàn") -> dict[str, Any]:
    body = {"studentId": str(p.student_id), "semesterId": str(p.semester_id), "expectedAmount": amount, "note": note}
    return await admin.call("POST", "/admin/tuition/refunds", body)


async def row(admin: Api, p: Payer, loc: str = "tat-ca") -> dict[str, Any] | None:
    d = (await admin.call("GET", f"/admin/tuition?semesterId={p.semester_id}&loc={loc}&pageSize=200"))["data"]
    return next((r for r in d["items"] if r["studentCode"] == p.student_code), None)


async def test_l1b_paid_then_all_classes_cancelled_still_listed(
    admin: Api, client: AsyncClient, db_test: AsyncDatabase[Doc]
) -> None:
    p = await make_payer(client, db_test, credits=(3, 3, 2))
    await paid_order(p, 8_000_000)
    await db_test["enrollments"].delete_many({"studentId": p.student_id})  # PĐT hủy CẢ 3 lớp (Gđ 13)
    r = await row(admin, p, "thua")
    assert r is not None and r["balance"] == -8_000_000 and r["credits"] == 0 and r["status"] == "credit"
    assert [x["txnRef"] for x in r["paidRefs"]] and r["paidRefs"][0]["transactionNo"]
    exp = (await admin.call("GET", f"/admin/tuition/export?semesterId={p.semester_id}"))["data"]["items"]
    assert any(x["studentCode"] == p.student_code and x["balance"] == -8_000_000 for x in exp)
    me = (await p.api.call("GET", f"/me/tuition?semesterId={p.semester_id}"))["data"]
    assert me["ledger"]["status"] == "credit" and [x["status"] for x in me["payments"]] == ["paid"]


async def test_l3_refund_rules(admin: Api, client: AsyncClient, db_test: AsyncDatabase[Doc]) -> None:
    owing = await make_payer(client, db_test)
    assert (await refund(admin, owing, 1))["code"] == "NOTHING_TO_REFUND"

    p = await make_payer(client, db_test)  # 3 TC = 3.000.000
    ref = await paid_order(p, 3_500_000)
    assert (await refund(admin, p, 400_000))["code"] == "PREVIEW_STALE"
    ok = await refund(admin, p, 500_000)
    assert ok["ok"], ok
    doc = await db_test["tuitionrefunds"].find_one({"studentId": p.student_id})
    assert (
        doc is not None
        and doc["amount"] == 500_000
        and doc["paymentRefs"] == [ref]
        and doc["note"] == "Đã chuyển khoản hoàn"
    )
    r = await row(admin, p)
    assert r is not None and r["balance"] == 0 and r["refunded"] == 500_000 and r["status"] == "settled"
    assert await db_test["auditlogs"].count_documents({"action": "admin.tuition_refund", "targetId": doc["_id"]}) == 1
    notes = await db_test["notifications"].find({"userId": p.api.oid, "type": "tuition.refunded"}).to_list()
    assert len(notes) == 1 and "500.000 đ" in notes[0]["title"]


async def test_l3_note_is_filtered_like_cancel_note(
    admin: Api, client: AsyncClient, db_test: AsyncDatabase[Doc]
) -> None:
    p = await make_payer(client, db_test)
    await paid_order(p, 3_500_000)
    bad = await admin.raw(
        "POST",
        "/admin/tuition/refunds",
        {"studentId": str(p.student_id), "semesterId": str(p.semester_id), "expectedAmount": 500_000, "note": "hoàn‮đã"},
    )
    assert bad.status_code == 422


async def test_c1_two_refunds_at_once_only_one_wins(
    admin: Api, client: AsyncClient, db_test: AsyncDatabase[Doc], monkeypatch: pytest.MonkeyPatch
) -> None:
    """2 lần hoàn CHẮC CHẮN chồng nhau: chèn 0,4 s ngay sau bước đọc sổ trong transaction → cả 2 đọc cùng ảnh chụp "thừa
    500.000". Chỉ khóa theo SV (`$inc enrollmentRevision` ĐẦU transaction) → lần sau xung đột ghi → chạy lại → hết
    thừa (đột biến bỏ khóa → hoàn 2 lần = 1.000.000 → đỏ; trước khi chèn trễ, đột biến này LỌT)."""
    p = await make_payer(client, db_test)
    await paid_order(p, 3_500_000)
    real = tuition_service.totals_for

    async def slow(*args: Any, **kw: Any) -> Any:
        out = await real(*args, **kw)
        if kw.get("session") is not None:
            await asyncio.sleep(0.4)
        return out

    monkeypatch.setattr(tuition_service, "totals_for", slow)
    data = TuitionRefundInput.model_validate(
        {"studentId": str(p.student_id), "semesterId": str(p.semester_id), "expectedAmount": 500_000, "note": ""}
    )
    now = datetime.now(UTC)
    a, b = await asyncio.gather(
        tuition_service.mark_refund(db_test, admin.actor, data, now),
        tuition_service.mark_refund(db_test, admin.actor, data, now),
    )
    assert sorted([a["ok"], b["ok"]]) == [False, True], (a, b)
    total = sum(d["amount"] for d in await db_test["tuitionrefunds"].find({"studentId": p.student_id}).to_list())
    assert total == 500_000


async def test_c2_refund_and_new_enrollment_are_serialized(
    admin: Api, client: AsyncClient, db_test: AsyncDatabase[Doc]
) -> None:
    """Hoàn song song với "đăng ký thêm lớp" (transaction mô phỏng lõi: `$inc enrollmentRevision` trước)."""
    p = await make_payer(client, db_test)
    await paid_order(p, 3_500_000)

    async def enroll_more() -> None:
        async def tx(s: AsyncClientSession) -> None:
            await db_test["students"].update_one({"_id": p.student_id}, {"$inc": {"enrollmentRevision": 1}}, session=s)
            await db_test["enrollments"].insert_one(
                {
                    "studentId": p.student_id,
                    "semesterId": p.semester_id,
                    "classSectionId": ObjectId(),
                    "courseId": ObjectId(),
                    "credits": 1,
                },
                session=s,
            )

        await with_transaction(tx)

    res, _ = await asyncio.gather(refund(admin, p, 500_000), enroll_more())
    r = await row(admin, p)
    assert r is not None
    refunded = sum(d["amount"] for d in await db_test["tuitionrefunds"].find({"studentId": p.student_id}).to_list())
    assert refunded in (0, 500_000)
    assert r["balance"] == 4 * 1_000_000 - 3_500_000 + refunded  # sổ cuối nhất quán
    assert refunded <= 500_000  # không hoàn quá phần thừa của bất kỳ ảnh chụp nào
    if not res["ok"]:
        assert res["code"] in ("NOTHING_TO_REFUND", "PREVIEW_STALE")


async def test_l4_price_locked_by_transactions(admin: Api, client: AsyncClient, db_test: AsyncDatabase[Doc]) -> None:
    def body(sem: Doc, price: int | None, due: str = "") -> dict[str, Any]:
        a, b = sem["academicYear"].split("-")
        return {
            "academicYear": sem["academicYear"],
            "term": sem["term"],
            "name": sem["name"],
            "startDate": f"{a}-09-01",
            "endDate": f"{b}-01-20",
            "minCredits": 0,
            "maxCredits": 25,
            "isCurrent": False,
            "tuitionPerCredit": price,
            "tuitionDueDate": due,
        }

    years = iter(f"20{n}-20{n + 1}" for n in range(60, 70))
    for status, extra, locked in (
        ("paid", {}, True),
        ("review", {}, True),
        ("pending", {}, True),
        ("expired", {}, False),
        ("failed", {}, False),
        ("pending", {"expiresAt": datetime.now(UTC) - timedelta(minutes=30)}, False),  # quá hạn + 5′ → không khóa
    ):
        p = await make_payer(client, db_test)
        await db_test["semesters"].update_one(
            {"_id": p.semester_id}, {"$set": {"academicYear": next(years), "term": 1}}
        )
        sem = await db_test["semesters"].find_one({"_id": p.semester_id})
        assert sem is not None
        await paid_order(p, 1_000_000, status=status, **extra)
        res = await admin.call("PUT", f"/admin/semesters/{p.semester_id}", body(sem, 1_100_000))
        assert (res.get("code") == "TUITION_LOCKED") is locked, (status, extra, res)
        if locked:
            cleared = await admin.call("PUT", f"/admin/semesters/{p.semester_id}", body(sem, None))
            assert cleared["code"] == "TUITION_LOCKED"  # bỏ trống = đổi giá
            due_only = await admin.call("PUT", f"/admin/semesters/{p.semester_id}", body(sem, 1_000_000, "2027-03-20"))
            assert due_only["ok"], due_only  # chỉ đổi hạn nộp → được
            absent = {k: v for k, v in body(sem, 0).items() if k not in ("tuitionPerCredit", "tuitionDueDate")}
            assert (await admin.call("PUT", f"/admin/semesters/{p.semester_id}", absent))["ok"]  # vắng khóa = giữ giá


async def test_l8_semester_with_payments_or_refunds_cannot_be_deleted(
    admin: Api, client: AsyncClient, db_test: AsyncDatabase[Doc]
) -> None:
    p = await make_payer(client, db_test, credits=())
    await paid_order(p, 1_000_000, status="failed")
    res = await admin.call("DELETE", f"/admin/semesters/{p.semester_id}")
    assert res["code"] == "IN_USE" and "học phí" in res["error"]
    q = await make_payer(client, db_test, credits=())
    await db_test["tuitionrefunds"].insert_one({"studentId": q.student_id, "semesterId": q.semester_id, "amount": 1})
    assert (await admin.call("DELETE", f"/admin/semesters/{q.semester_id}"))["code"] == "IN_USE"


async def test_r1_review_filter(admin: Api, client: AsyncClient, db_test: AsyncDatabase[Doc]) -> None:
    p = await make_payer(client, db_test)
    await paid_order(p, 3_000_000, status="review")
    d = (await admin.call("GET", f"/admin/tuition?semesterId={p.semester_id}&loc=doi-soat"))["data"]
    assert [r["studentCode"] for r in d["items"]] == [p.student_code]
    assert d["items"][0]["review"] == 1 and d["summary"]["students"]["review"] == 1
    assert d["items"][0]["balance"] == 3_000_000  # lệnh đối soát KHÔNG tính đã thu


async def test_l9_export_has_tuition_without_internal_ids(client: AsyncClient, db_test: AsyncDatabase[Doc]) -> None:
    p = await make_payer(client, db_test)
    ref = await paid_order(p, 3_500_000)
    await db_test["tuitionrefunds"].insert_one(
        {
            "studentId": p.student_id,
            "semesterId": p.semester_id,
            "amount": 500_000,
            "paymentRefs": [ref],
            "note": "Hoàn",
            "at": datetime.now(UTC),
            "by": ObjectId(),
            "byUsername": "phongdaotao",
        }
    )
    data = await export_service.build_export(db_test, p.api.actor, datetime.now(UTC))
    assert data is not None
    tuition = data["tuition"]
    assert [x["txnRef"] for x in tuition["payments"]] == [ref]
    assert tuition["payments"][0]["semester"] == p.semester_code and tuition["refunds"][0]["amount"] == 500_000
    assert not re.search(r"[0-9a-f]{24}", json.dumps(tuition, ensure_ascii=False))
