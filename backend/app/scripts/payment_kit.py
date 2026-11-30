"""KỊCH BẢN THANH TOÁN HỌC PHÍ cho E2E + `check-security` (Gđ 14, P3) — dùng qua `python -m app.scripts.testkit
payment-*`.

- `payment_fixture --tag e2e|zzs`: chọn 3 SV seed CÓ ≥ 2 lớp ở học kỳ hiện tại (không phải tài khoản demo/E2E khác,
không
  thuộc fixture khác): SV-PAY (còn nợ, để thanh toán) · SV-CREDIT (1 lệnh `paid` provider `testkit` = phải thu +
  500.000)
  · SV-REVIEW (1 lệnh `review`). Ghi `testkit_fixtures {kind: "payment", tag, studentIds}`; in mã SV.
- `payment_reset --tag`: (gọi ĐẦU MỖI ca E2E) xóa lệnh / lần hoàn / "sổ VNPay giả" / thông báo `payment.*`, `tuition.*`
/
  bộ đếm `pay:` của SV fixture → dựng lại trạng thái gốc.
- `payment_undo --tag`: như reset + xóa nhật ký của lệnh/lần hoàn đó + bản ghi fixture. Chạy lại an toàn.
- `payment_age --tag --code <mã SV> --minutes N`: lùi `expiresAt` lệnh chờ của SV đó N phút (E2E "lệnh quá hạn").
CHỐT CHẶN DB: CHỈ `dkhp` / `dkhp_pytest`, không có `--force`; chặn TRƯỚC mọi truy vấn.
"""

import secrets
from datetime import UTC, datetime, timedelta
from typing import Any

from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase

from app.core.db import Doc
from app.payments import vnpay
from app.payments.fake_gateway import fake_return_query
from app.scripts.preference_kit import SAFE_DBS
from app.services.tuition_service import ledger, totals_for

FIXTURE_KIND = "payment"
DEMO_EXCLUDE = ("2451010001", "2451010003", "2451010099")  # SV demo, SV đọc phiếu báo ở `tuition.spec`, mã sai cố ý
CREDIT_EXTRA = 500_000
ROLES = ("pay", "credit", "review")


def guard_strict(name: str) -> None:
    if name not in SAFE_DBS:
        raise SystemExit(
            f"Từ chối chạy kịch bản thanh toán trên DB '{name}' (chỉ {sorted(SAFE_DBS)}, không có --force)."
        )


async def _current_priced(db: AsyncDatabase[Doc]) -> Doc:
    semester = await db["semesters"].find_one({"isCurrent": True})
    if semester is None or semester.get("tuitionPerCredit") is None:
        raise SystemExit("Học kỳ hiện tại chưa có đơn giá tín chỉ — chạy `npm run seed` trước.")
    return semester


async def _fixture(db: AsyncDatabase[Doc], tag: str) -> Doc | None:
    return await db["testkit_fixtures"].find_one({"kind": FIXTURE_KIND, "tag": tag})


def _order(student: Doc, semester: Doc, amount: int, status: str, now: datetime) -> Doc:
    ts = now.replace(microsecond=now.microsecond // 1000 * 1000)
    doc: Doc = {
        "_id": ObjectId(),
        "txnRef": vnpay.new_txn_ref(now, secrets.token_bytes(8)),
        "studentId": student["_id"],
        "userId": student["userId"],
        "studentCode": student["studentCode"],
        "semesterId": semester["_id"],
        "semesterCode": semester["code"],
        "amount": amount,
        "provider": "testkit",
        "status": status,
        "createDateVn": vnpay.vn_time(now),
        "expiresAt": ts + timedelta(minutes=15),
        "ipAddr": "127.0.0.1",
        "orderInfo": vnpay.order_info(semester["code"], student["studentCode"]),
        "payUrl": "",
        "createdAt": ts,
        "updatedAt": ts,
    }
    if status == "paid":
        doc["paidAt"] = ts
        doc["confirmedBy"] = "query"
        doc["gateway"] = {
            "transactionNo": str(90_000_000 + secrets.randbelow(9_999_999)),
            "bankCode": "NCB",
            "payDate": vnpay.vn_time(now),
            "responseCode": "00",
            "transactionStatus": "00",
        }
    else:
        doc["gateway"] = {"bankCode": "NCB", "responseCode": "00", "transactionStatus": "07"}
    return doc


async def _seed_orders(db: AsyncDatabase[Doc], fx: Doc, now: datetime) -> None:
    semester = await db["semesters"].find_one({"_id": fx["semesterId"]})
    if semester is None:
        raise SystemExit("Học kỳ của fixture không còn — chạy `payment-undo` rồi tạo lại.")
    students = {s["_id"]: s for s in await db["students"].find({"_id": {"$in": fx["studentIds"]}}).to_list()}
    totals = await totals_for(db, semester["_id"], fx["studentIds"])
    price = int(semester["tuitionPerCredit"])
    for role, sid in zip(ROLES, fx["studentIds"], strict=True):
        due = ledger(totals.get(str(sid), {"credits": 0})["credits"], price)["due"]
        if role == "credit":
            await db["tuitionpayments"].insert_one(_order(students[sid], semester, due + CREDIT_EXTRA, "paid", now))
        elif role == "review":
            await db["tuitionpayments"].insert_one(_order(students[sid], semester, due, "review", now))


async def _clear(db: AsyncDatabase[Doc], fx: Doc, *, with_logs: bool) -> dict[str, int]:
    sids: list[ObjectId] = fx["studentIds"]
    users = [s["userId"] for s in await db["students"].find({"_id": {"$in": sids}}, {"userId": 1}).to_list()]
    orders = await db["tuitionpayments"].find({"studentId": {"$in": sids}}, {"_id": 1, "txnRef": 1}).to_list()
    refunds = await db["tuitionrefunds"].find({"studentId": {"$in": sids}}, {"_id": 1}).to_list()
    out = {
        "payments": (await db["tuitionpayments"].delete_many({"studentId": {"$in": sids}})).deleted_count,
        "refunds": (await db["tuitionrefunds"].delete_many({"studentId": {"$in": sids}})).deleted_count,
        "fakeGateway": (
            await db["fake_gateway_txns"].delete_many({"_id": {"$in": [o["txnRef"] for o in orders]}})
        ).deleted_count,
        "notifications": (
            await db["notifications"].delete_many(
                {"userId": {"$in": users}, "type": {"$regex": r"^(payment|tuition)\."}}
            )
        ).deleted_count,
        "counters": (
            await db["usage_counters"].delete_many(
                {"_id": {"$regex": "^pay:(create|query):(" + "|".join(str(u) for u in users) + "):"}}
            )
        ).deleted_count
        if users
        else 0,
    }
    if with_logs:
        targets = [o["_id"] for o in orders] + [r["_id"] for r in refunds]
        out["auditlogs"] = (
            await db["auditlogs"].delete_many(
                {"targetType": {"$in": ["TuitionPayment", "TuitionRefund"]}, "targetId": {"$in": targets}}
            )
        ).deleted_count
    return out


async def _codes(db: AsyncDatabase[Doc], fx: Doc) -> dict[str, str]:
    by_id = {
        s["_id"]: s["studentCode"] for s in await db["students"].find({"_id": {"$in": fx["studentIds"]}}).to_list()
    }
    return {role: by_id[sid] for role, sid in zip(ROLES, fx["studentIds"], strict=True)}


async def payment_fixture(db: AsyncDatabase[Doc], *, tag: str = "e2e", now: datetime | None = None) -> dict[str, Any]:
    guard_strict(db.name)
    now = now or datetime.now(UTC)
    fx = await _fixture(db, tag)
    if fx is None:
        semester = await _current_priced(db)
        taken: set[ObjectId] = set()
        async for other in db["testkit_fixtures"].find({}, {"studentIds": 1}):
            taken.update(other.get("studentIds") or [])
        counts = await (
            await db["enrollments"].aggregate(
                [
                    {"$match": {"semesterId": semester["_id"]}},
                    {"$group": {"_id": "$studentId", "n": {"$sum": 1}}},
                    {"$match": {"n": {"$gte": 2}}},
                ]
            )
        ).to_list()
        candidates = await (
            db["students"]
            .find(
                {
                    "_id": {"$in": [c["_id"] for c in counts if c["_id"] not in taken]},
                    "studentCode": {"$nin": list(DEMO_EXCLUDE)},
                },
                {"studentCode": 1},
            )
            .sort("studentCode", -1)
            .limit(3)
            .to_list()
        )
        if len(candidates) < 3:
            raise SystemExit("Không đủ 3 SV có ≥ 2 lớp ở học kỳ hiện tại — chạy `npm run seed` trước.")
        fx = {
            "kind": FIXTURE_KIND,
            "tag": tag,
            "semesterId": semester["_id"],
            "studentIds": [c["_id"] for c in candidates],
            "startedAt": now,
        }
        await db["testkit_fixtures"].insert_one(fx)
    await _clear(db, fx, with_logs=False)
    await _seed_orders(db, fx, now)
    return {"database": db.name, "tag": tag, **await _codes(db, fx)}


async def payment_reset(db: AsyncDatabase[Doc], *, tag: str = "e2e", now: datetime | None = None) -> dict[str, Any]:
    guard_strict(db.name)
    fx = await _fixture(db, tag)
    if fx is None:
        return {"database": db.name, "tag": tag, "reset": False}
    cleared = await _clear(db, fx, with_logs=False)
    await _seed_orders(db, fx, now or datetime.now(UTC))
    return {"database": db.name, "tag": tag, "reset": True, **cleared, **await _codes(db, fx)}


async def payment_undo(db: AsyncDatabase[Doc], *, tag: str = "e2e") -> dict[str, Any]:
    guard_strict(db.name)
    fx = await _fixture(db, tag)
    if fx is None:
        return {"database": db.name, "tag": tag, "fixtures": 0}
    cleared = await _clear(db, fx, with_logs=True)
    await db["testkit_fixtures"].delete_one({"_id": fx["_id"]})
    return {"database": db.name, "tag": tag, "fixtures": 1, **cleared}


async def payment_age(db: AsyncDatabase[Doc], *, tag: str, code: str, minutes: int) -> dict[str, Any]:
    guard_strict(db.name)
    fx = await _fixture(db, tag)
    student = await db["students"].find_one({"studentCode": code}, {"_id": 1})
    if fx is None or student is None or student["_id"] not in fx["studentIds"]:
        raise SystemExit("SV không thuộc fixture thanh toán của tag này.")
    res = await db["tuitionpayments"].update_many(
        {"studentId": student["_id"], "status": "pending"},
        [{"$set": {"expiresAt": {"$subtract": ["$expiresAt", minutes * 60_000]}, "lastQueryAt": None}}],
    )
    return {"database": db.name, "aged": res.modified_count}


async def payment_fake_complete(db: AsyncDatabase[Doc], *, tag: str, code: str, outcome: str) -> dict[str, Any]:
    """E2E (E11): ghi "sổ VNPay giả" cho lệnh CHỜ của SV fixture — như cổng giả lập nhưng KHÔNG gọi IPN, KHÔNG chuyển
    trang — rồi in chuỗi trả về ĐÃ KÝ (bí mật THỬ) để kịch bản sửa chữ ký trên URL."""
    guard_strict(db.name)
    fx = await _fixture(db, tag)
    student = await db["students"].find_one({"studentCode": code}, {"_id": 1})
    if fx is None or student is None or student["_id"] not in fx["studentIds"] or outcome not in _OUTCOMES:
        raise SystemExit("SV không thuộc fixture thanh toán của tag này / kết quả lạ.")
    order = await db["tuitionpayments"].find_one({"studentId": student["_id"], "status": "pending"})
    if order is None:
        raise SystemExit("SV không có lệnh chờ.")
    now = datetime.now(UTC)
    record = {
        "_id": order["txnRef"],
        "outcome": outcome,
        "amount": order["amount"],
        "transactionNo": str(10_000_000 + secrets.randbelow(89_999_999)),
        "payDate": vnpay.vn_time(now),
        "createdAt": now,
    }
    await db["fake_gateway_txns"].replace_one({"_id": order["txnRef"]}, record, upsert=True)
    query = fake_return_query(vnpay.TEST_TMN_CODE, vnpay.TEST_VNPAY_SECRET, order, record)
    return {"txnRef": order["txnRef"], "returnQuery": query}


_OUTCOMES = ("success", "success_no_ipn", "cancel", "insufficient")


async def payment_ipn_sample(db: AsyncDatabase[Doc], *, tag: str = "zzs") -> dict[str, Any]:
    """`check-security`: 1 lệnh CHỜ (cổng giả) của SV-PAY + chuỗi IPN "thành công" ĐÃ KÝ bằng bí mật THỬ — gửi qua route
    Next công khai để chứng minh: đúng chữ ký → `00`, gửi lại → `02`; sửa / trùng tham số → `97`."""
    guard_strict(db.name)
    fx = await _fixture(db, tag)
    if fx is None:
        raise SystemExit("Chưa có fixture thanh toán của tag này — `payment-fixture` trước.")
    student = await db["students"].find_one({"_id": fx["studentIds"][0]})
    semester = await db["semesters"].find_one({"_id": fx["semesterId"]})
    if student is None or semester is None:
        raise SystemExit("Fixture thanh toán hỏng — `payment-undo` rồi tạo lại.")
    await db["tuitionpayments"].delete_many({"studentId": student["_id"], "status": "pending"})
    now = datetime.now(UTC)
    order = _order(student, semester, 1_000_000, "pending", now)
    order.pop("gateway", None)
    order["provider"] = "fake"
    await db["tuitionpayments"].insert_one(order)
    record = {
        "outcome": "success",
        "transactionNo": str(10_000_000 + secrets.randbelow(89_999_999)),
        "payDate": vnpay.vn_time(now),
    }
    return {
        "txnRef": order["txnRef"],
        "query": fake_return_query(vnpay.TEST_TMN_CODE, vnpay.TEST_VNPAY_SECRET, order, record),
    }
