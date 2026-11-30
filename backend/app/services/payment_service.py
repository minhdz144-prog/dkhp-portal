"""THANH TOÁN HỌC PHÍ QUA VNPAY SANDBOX (Gđ 14, P3).

- **Số tiền tính ở MÁY CHỦ** (`tuition_service`): số trình duyệt gửi chỉ để đối chiếu (`PREVIEW_STALE`), không bao giờ
  là số tiền của lệnh.
- **ADR 1 — mọi kết quả MANG CHỮ KÝ VNPay hợp lệ là sự thật, ai chuyển tới cũng vậy:** IPN, chuỗi trả về, querydr
  đều đi vào MỘT hàm `confirm_payment` (nơi DUY NHẤT ghi `paid`/`failed`/`review`), idempotent bằng CAS trên trạng thái.
  Tham số KHÔNG có chữ ký đúng thì không bao giờ được ghi — chỉ kích hoạt querydr.
- **ADR 2 — lệnh chờ không bao giờ kẹt; tiền về muộn vẫn ghi:** quá `expiresAt + 5′` (khi có POST chạm tới) lệnh LUÔN
  rời `pending` (sau 1 lần querydr), nhưng `expired`/`failed`/`review` vẫn nhận xác nhận thành công muộn (`late: true`).
- Mỗi giao dịch thành công: ĐÚNG 1 AuditLog `payment.paid` + 1 thông báo, ghi CÙNG transaction đổi trạng thái.
- Chỉ GHI qua POST (`api/middleware.py`: GET không bao giờ ghi). KHÔNG import lõi đăng ký.
"""

import logging
import secrets
from datetime import UTC, datetime, timedelta
from typing import Any, Literal

from bson import ObjectId
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.database import AsyncDatabase
from pymongo.errors import PyMongoError

from app.core.config import effective_payment_provider, payment_gateway_config, settings
from app.core.counters import hit
from app.core.db import Doc, with_transaction
from app.core.result import err, ok
from app.domain.datetime_vn import VN_TZ
from app.domain.money import format_vnd
from app.payments import vnpay
from app.payments.fake_gateway import FakeOutcome, fake_return_query
from app.payments.gateway import PaymentGateway, QueryOutcome, gateway_for
from app.payments.vnpay import VerifiedResult
from app.schemas.auth import CurrentUser
from app.schemas.common import iso_js, to_object_id
from app.services.admin_common import audit, duplicate_field, is_duplicate_key, system_audit
from app.services.notification_service import notification_doc
from app.services.tuition_service import ledger, totals_for

logger = logging.getLogger("lo_trinh")

COL = "tuitionpayments"
PENDING_GRACE = timedelta(minutes=5)  # ADR 2: quá `expiresAt + 5′` thì rời `pending`
RESUME_MARGIN = timedelta(minutes=2)  # "tiếp tục thanh toán" lệnh cũ chỉ khi còn > 2′
QUERY_SPACING = timedelta(seconds=3)  # querydr ≥ 3 s/lệnh (VNPay báo 94 nếu gọi dồn)
LATE_QUERY_WINDOW = timedelta(hours=24)  # còn hỏi lại VNPay cho lệnh đã hết hạn < 24 giờ
MIN_AMOUNT = 5_000
MAX_AMOUNT = 1_000_000_000  # trần 1 giao dịch của VNPay (không gồm)

ConfirmResult = Literal["ok", "already", "not_found", "review", "pending"]

RESPONSE_MESSAGES = {
    "00": "Giao dịch thành công.",
    "07": "Giao dịch bị nghi ngờ — đang đối soát với VNPay.",
    "09": "Thẻ/tài khoản chưa đăng ký dịch vụ Internet Banking.",
    "10": "Xác thực thông tin thẻ/tài khoản sai quá 3 lần.",
    "11": "Đã hết thời gian chờ thanh toán.",
    "12": "Thẻ/tài khoản bị khóa.",
    "13": "Nhập sai mã OTP.",
    "24": "Bạn đã hủy giao dịch.",
    "51": "Tài khoản không đủ số dư.",
    "65": "Vượt hạn mức giao dịch trong ngày.",
    "75": "Ngân hàng đang bảo trì.",
    "79": "Nhập sai mật khẩu thanh toán quá số lần quy định.",
}


def _cfg_gateway(db: AsyncDatabase[Doc], for_confirm: bool = False) -> PaymentGateway | None:
    """`for_confirm`: đồng bộ / hết hạn VẪN hỏi VNPay khi đã tắt tạo lệnh (`off`) — quay lui không mất tiền (M1)."""
    cfg = payment_gateway_config(settings, for_confirm=for_confirm)
    return gateway_for(cfg, db) if cfg is not None else None


class _PriceChanged(Exception):
    """Đơn giá học kỳ đổi giữa lúc tính số dư và lúc chèn lệnh (review M2) → hủy transaction, báo PREVIEW_STALE."""


def _hour(now: datetime) -> tuple[str, datetime]:
    local = now.astimezone(VN_TZ)
    start = local.replace(minute=0, second=0, microsecond=0)
    return start.strftime("%Y%m%d%H"), (start + timedelta(hours=1)).astimezone(UTC)


def _ms(now: datetime) -> datetime:
    return now.replace(microsecond=now.microsecond // 1000 * 1000)


async def _student(db: AsyncDatabase[Doc], actor: CurrentUser) -> Doc | None:
    uid = to_object_id(actor["id"])
    return None if uid is None else await db["students"].find_one({"userId": uid}, {"studentCode": 1, "userId": 1})


def _gateway_fields(r: VerifiedResult, paid: bool) -> Doc:
    g: Doc = {
        "bankCode": r.bank_code,
        "payDate": r.pay_date,
        "responseCode": r.response_code,
        "transactionStatus": r.transaction_status,
    }
    if paid and r.transaction_no and r.transaction_no != "0":
        g["transactionNo"] = r.transaction_no  # CHỈ lệnh đã trả (mã GD của giao dịch hủy thường là "0")
    return g


def _payment_meta(order: Doc, **extra: Any) -> Doc:
    return {
        "txnRef": order["txnRef"],
        "amount": order["amount"],
        "studentCode": order.get("studentCode"),
        "semesterCode": order.get("semesterCode"),
        **extra,
    }


# ---------------------------------------------------------------- xác nhận: NƠI DUY NHẤT ghi paid/failed/review


async def confirm_payment(db: AsyncDatabase[Doc], r: VerifiedResult, source: str, now: datetime) -> ConfirmResult:
    """Ghi nhận kết quả ĐÃ KIỂM chữ ký (IPN / trả về / querydr). Idempotent: lần sau → `already`.
    Callback transaction CHỈ thao tác DB trong session (driver có thể chạy lại)."""
    order = await db[COL].find_one({"txnRef": r.txn_ref})
    if order is None:
        return "not_found"
    ts = _ms(now)
    if r.amount != int(order["amount"]) * 100:
        # Số tiền lệch với lệnh mình tạo (không xảy ra nếu chữ ký đúng + tạo đúng) → đối soát, KHÔNG tính đã thu
        async def tx_mismatch(s: AsyncClientSession) -> bool:
            res = await db[COL].update_one(
                {"_id": order["_id"], "status": "pending"},
                {
                    "$set": {
                        "status": "review",
                        "gateway": _gateway_fields(r, False),
                        "confirmedBy": source,
                        "reviewReason": "amount_mismatch",
                        "updatedAt": ts,
                    }
                },
                session=s,
            )
            if res.modified_count == 0:
                return False
            meta = _payment_meta(order, source=source, reason="amount_mismatch", gatewayAmount=r.amount // 100)
            await db["auditlogs"].insert_one(
                system_audit("payment.review", "TuitionPayment", order["_id"], meta, ts), session=s
            )
            return True

        await with_transaction(tx_mismatch)
        return "review"

    kind = vnpay.classify_result(r)
    if kind == "unfinished":
        return "pending"
    if kind == "success":

        async def tx_paid(s: AsyncClientSession) -> bool:
            cur = await db[COL].find_one({"_id": order["_id"]}, {"status": 1}, session=s)
            if cur is None or cur["status"] == "paid":
                return False
            late = cur["status"] != "pending"
            res = await db[COL].update_one(
                {"_id": order["_id"], "status": cur["status"]},
                {
                    "$set": {
                        "status": "paid",
                        "paidAt": ts,
                        "gateway": _gateway_fields(r, True),
                        "confirmedBy": source,
                        "late": late,
                        "updatedAt": ts,
                    }
                },
                session=s,
            )
            if res.modified_count == 0:
                return False
            meta = _payment_meta(order, source=source, fromStatus=cur["status"])
            await db["auditlogs"].insert_one(
                system_audit("payment.paid", "TuitionPayment", order["_id"], meta, ts), session=s
            )
            body = (
                f"Mã giao dịch {order['txnRef']} · học kỳ {order.get('semesterCode', '')}. "
                "Số liệu tạm tính — mức thu chính thức theo thông báo học phí của Nhà trường."
            )
            await db["notifications"].insert_one(
                notification_doc(
                    order["userId"],
                    "payment.paid",
                    f"Đã nhận học phí {format_vnd(int(order['amount']))}",
                    now=ts,
                    body=body,
                    href="/sinh-vien/hoc-phi",
                ),
                session=s,
            )
            return True

        return "ok" if await with_transaction(tx_paid) else "already"

    target = "failed" if kind == "failure" else "review"
    action = "payment.failed" if kind == "failure" else "payment.review"

    async def tx_final(s: AsyncClientSession) -> bool:
        res = await db[COL].update_one(
            {"_id": order["_id"], "status": "pending"},
            {"$set": {"status": target, "gateway": _gateway_fields(r, False), "confirmedBy": source, "updatedAt": ts}},
            session=s,
        )
        if res.modified_count == 0:
            return False
        meta = _payment_meta(order, source=source, responseCode=r.response_code, transactionStatus=r.transaction_status)
        await db["auditlogs"].insert_one(system_audit(action, "TuitionPayment", order["_id"], meta, ts), session=s)
        return True

    return "ok" if await with_transaction(tx_final) else "already"


# ---------------------------------------------------------------- IPN (VNPay → route Next → đây)

IPN_CODES: dict[ConfirmResult, str] = {"ok": "00", "already": "02", "not_found": "01", "review": "04", "pending": "99"}


async def handle_ipn(db: AsyncDatabase[Doc], raw_query: str, now: datetime) -> dict[str, str]:
    """Trả lời VNPay `{"RspCode","Message"}`. KHÔNG chạm DB trước khi kiểm xong chữ ký; sai → `97`, không nhật ký."""
    cfg = payment_gateway_config(settings, for_confirm=True)
    params = vnpay.parse_vnp_query(raw_query)
    r = vnpay.verify(params, cfg.secret, cfg.tmn_code) if params is not None and cfg is not None else None
    if r is None:
        return vnpay.ipn_reply("97")
    try:
        result = await confirm_payment(db, r, "ipn-endpoint", now)
    except PyMongoError:
        logger.exception("[handle_ipn] %s", r.txn_ref)
        return vnpay.ipn_reply("99")
    return vnpay.ipn_reply(IPN_CODES[result])


# ---------------------------------------------------------------- hết hạn (ADR 2) + hỏi lại VNPay


async def _claim_query(db: AsyncDatabase[Doc], order: Doc, now: datetime) -> bool:
    """CAS `lastQueryAt` — tối đa 1 querydr / 3 s / lệnh dù nhiều tab cùng hỏi."""
    res = await db[COL].update_one(
        {"_id": order["_id"], "$or": [{"lastQueryAt": None}, {"lastQueryAt": {"$lt": now - QUERY_SPACING}}]},
        {"$set": {"lastQueryAt": _ms(now)}},
    )
    return res.modified_count == 1


def _describe(q: QueryOutcome) -> str:
    if isinstance(q, VerifiedResult):
        return f"{q.response_code}/{q.transaction_status}"
    return q


async def _query_and_confirm(db: AsyncDatabase[Doc], gw: PaymentGateway, order: Doc, now: datetime) -> str:
    q = await gw.query(order, now)
    if isinstance(q, VerifiedResult):
        await confirm_payment(db, q, "query", now)
    desc = _describe(q)
    await db[COL].update_one({"_id": order["_id"]}, {"$set": {"lastQueryResult": desc}})
    return desc


async def expire_if_stale(db: AsyncDatabase[Doc], gw: PaymentGateway | None, order: Doc, now: datetime) -> Doc:
    """Lệnh `pending` quá `expiresAt + 5′` → hỏi VNPay 1 lần (đã trả → `paid`) rồi LUÔN rời `pending` → `expired`.
    CHỈ gọi từ đường POST. Trả lệnh sau khi xử lý."""
    if order["status"] != "pending" or now < order["expiresAt"] + PENDING_GRACE:
        return order
    last = "skipped"
    if gw is not None and await _claim_query(db, order, now):
        last = await _query_and_confirm(db, gw, order, now)
    ts = _ms(now)

    async def tx(s: AsyncClientSession) -> None:
        res = await db[COL].update_one(
            {"_id": order["_id"], "status": "pending"},
            {"$set": {"status": "expired", "lastQueryResult": last, "updatedAt": ts}},
            session=s,
        )
        if res.modified_count == 1:
            meta = _payment_meta(order, lastQueryResult=last)
            await db["auditlogs"].insert_one(
                system_audit("payment.expire", "TuitionPayment", order["_id"], meta, ts), session=s
            )

    await with_transaction(tx)
    return await db[COL].find_one({"_id": order["_id"]}) or order


# ---------------------------------------------------------------- tạo lệnh


def _new_order(
    *, student: Doc, semester: Doc, amount: int, ip: str, now: datetime, ttl_minutes: int, provider: str
) -> Doc:
    ts = _ms(now)
    return {
        "_id": ObjectId(),
        "txnRef": vnpay.new_txn_ref(now, secrets.token_bytes(8)),
        "studentId": student["_id"],
        "userId": student["userId"],
        "studentCode": student["studentCode"],
        "semesterId": semester["_id"],
        "semesterCode": semester["code"],
        "amount": amount,
        "provider": provider,
        "status": "pending",
        "createDateVn": vnpay.vn_time(now),
        "expiresAt": ts + timedelta(minutes=ttl_minutes),
        "ipAddr": ip[:45] or "127.0.0.1",
        "orderInfo": vnpay.order_info(semester["code"], student["studentCode"]),
        "createdAt": ts,
        "updatedAt": ts,
    }


def _order_view(order: Doc) -> Doc:
    return {
        "txnRef": order["txnRef"],
        "payUrl": order["payUrl"],
        "amount": order["amount"],
        "expiresAt": iso_js(order["expiresAt"]),
    }


async def _balance(db: AsyncDatabase[Doc], semester: Doc, student_id: ObjectId) -> Doc:
    t = (await totals_for(db, semester["_id"], [student_id])).get(str(student_id))
    t = t or {"credits": 0, "paid": 0, "refunded": 0}
    return ledger(t["credits"], int(semester["tuitionPerCredit"]), t["paid"], t["refunded"])


async def create_payment(
    db: AsyncDatabase[Doc], actor: CurrentUser, semester_id: str, expected_amount: int, ip: str, now: datetime
) -> Doc:
    """`POST /me/payments` — lệnh thanh toán TOÀN BỘ số dư hiện tại. 2 tab cùng bấm = 1 lệnh."""
    provider = effective_payment_provider(settings)
    gw = _cfg_gateway(db)
    if provider == "off" or gw is None:
        return err("Thanh toán trực tuyến đang tắt.", "PAYMENT_DISABLED")
    student = await _student(db, actor)
    if student is None:
        return err("Chỉ tài khoản sinh viên mới thanh toán được học phí.", "FORBIDDEN")
    sid = to_object_id(semester_id)
    semester = await db["semesters"].find_one({"_id": sid}) if sid else None
    if semester is None:
        return err("Học kỳ không tồn tại.", "NOT_FOUND")
    if semester.get("tuitionPerCredit") is None:
        return err("Học kỳ chưa công bố học phí.", "NOT_PUBLISHED")
    key, until = _hour(now)
    if not await hit(db, f"pay:create:{actor['id']}:{key}", settings.payment_creates_per_hour, until):
        return err("Bạn đã tạo quá nhiều lệnh thanh toán trong giờ này. Vui lòng thử lại sau.", "RATE_LIMITED")
    scope = {"studentId": student["_id"], "semesterId": semester["_id"]}
    if await db[COL].find_one({**scope, "status": "review"}, {"_id": 1}):
        return err(
            "Có giao dịch đang đối soát với VNPay — liên hệ Phòng Đào tạo trước khi thanh toán tiếp.", "REVIEW_PENDING"
        )

    async def reuse(old: Doc) -> Doc | None:
        """Lệnh chờ CÒN HẠN: đã trả → báo; cùng số tiền + còn > 2′ → trả lại chính nó; khác → PENDING_EXISTS."""
        old = await expire_if_stale(db, gw, old, now)
        if old["status"] == "pending" and await _claim_query(db, old, now):
            await _query_and_confirm(db, gw, old, now)
            old = await db[COL].find_one({"_id": old["_id"]}) or old
        if old["status"] == "paid":
            return err("Đã ghi nhận thanh toán của lệnh trước — tải lại trang để xem số dư.", "NOTHING_TO_PAY")
        if old["status"] != "pending":
            return None  # đã rời trạng thái chờ → coi như không có
        book = await _balance(db, semester, student["_id"])
        if old["amount"] == book["balance"] and now < old["expiresAt"] - RESUME_MARGIN:
            return ok(_order_view(old))
        return {
            **err("Đang có lệnh thanh toán chờ xử lý — đợi lệnh đó hết hạn rồi thử lại.", "PENDING_EXISTS"),
            "data": {"expiresAt": iso_js(old["expiresAt"])},
        }

    old = await db[COL].find_one({**scope, "status": "pending"})
    if old is not None and (out := await reuse(old)) is not None:
        return out

    book = await _balance(db, semester, student["_id"])
    balance = int(book["balance"])
    if balance <= 0:
        return err("Không còn khoản học phí nào phải nộp.", "NOTHING_TO_PAY")
    if balance < MIN_AMOUNT or balance >= MAX_AMOUNT:
        return err(f"Số tiền {format_vnd(balance)} nằm ngoài giới hạn thanh toán trực tuyến.", "AMOUNT_OUT_OF_RANGE")
    if expected_amount != balance:
        return err("Số tiền phải nộp vừa thay đổi — tải lại trang để xem số mới.", "PREVIEW_STALE")

    order = _new_order(
        student=student,
        semester=semester,
        amount=balance,
        ip=ip,
        now=now,
        ttl_minutes=settings.payment_order_ttl_minutes,
        provider=gw.config.mode,
    )
    order["payUrl"] = gw.pay_url(order)

    async def tx(s: AsyncClientSession) -> None:
        # Ghi CÓ ĐIỀU KIỆN lên học kỳ (đúng đơn giá đã dùng tính số dư): `save_semester` cũng ghi document này trong
        # transaction → 2 bên xung đột ghi, không bên nào lọt qua khóa đơn giá (write skew — review M2)
        res = await db["semesters"].update_one(
            {"_id": semester["_id"], "tuitionPerCredit": semester["tuitionPerCredit"]},
            {"$inc": {"paymentRev": 1}},
            session=s,
        )
        if res.matched_count == 0:
            raise _PriceChanged
        await db[COL].insert_one(order, session=s)
        meta = _payment_meta(order)
        await db["auditlogs"].insert_one(
            audit(actor, "payment.create", "TuitionPayment", order["_id"], meta), session=s
        )

    try:
        await with_transaction(tx)
    except _PriceChanged:
        return err("Đơn giá học kỳ vừa thay đổi — tải lại trang để xem số mới.", "PREVIEW_STALE")
    except PyMongoError as e:
        if is_duplicate_key(e) and duplicate_field(e) == "studentId":
            # tab khác vừa tạo lệnh chờ cho cùng (SV, học kỳ) → áp lại luật "còn hạn" trên lệnh đó
            other = await db[COL].find_one({**scope, "status": "pending"})
            if other is not None and (out := await reuse(other)) is not None:
                return out
        logger.exception("[create_payment]")
        return err("Không tạo được lệnh thanh toán. Vui lòng thử lại.")
    return ok(_order_view(order))


# ---------------------------------------------------------------- đồng bộ (trang trả về / trang Học phí)


def _sync_view(order: Doc, return_verified: bool | None) -> Doc:
    gateway: Doc = order.get("gateway") or {}
    code = str(gateway.get("responseCode") or "")
    view: Doc = {
        "txnRef": order["txnRef"],
        "status": order["status"],
        "amount": order["amount"],
        "expiresAt": iso_js(order["expiresAt"]),
        "paidAt": iso_js(order["paidAt"]) if order.get("paidAt") else None,
        "message": RESPONSE_MESSAGES.get(code, ""),
        "returnVerified": return_verified,
    }
    return view


async def sync_payment(
    db: AsyncDatabase[Doc], actor: CurrentUser, txn_ref: str, return_query: str | None, now: datetime
) -> Doc:
    """`POST /me/payments/{ref}/sync` — trang trả về (kèm chuỗi trả về) / trang Học phí (không). Lệnh KHÔNG thuộc SV của
    phiên → NOT_FOUND (không lộ tồn tại). Chuỗi trả về có chữ ký đúng → xác nhận (ADR 1); thiếu/sai → hỏi VNPay."""
    student = await _student(db, actor)
    order = (
        await db[COL].find_one({"txnRef": txn_ref, "studentId": student["_id"]})
        if student is not None and vnpay.TXN_REF_RE.fullmatch(txn_ref)
        else None
    )
    if order is None:
        return err("Không tìm thấy giao dịch.", "NOT_FOUND")
    gw = _cfg_gateway(db, for_confirm=True)
    cfg = payment_gateway_config(settings, for_confirm=True)
    return_verified: bool | None = None
    if return_query:
        params = vnpay.parse_vnp_query(return_query)
        r = vnpay.verify(params, cfg.secret, cfg.tmn_code) if params is not None and cfg is not None else None
        return_verified = r is not None and r.txn_ref == txn_ref
        if r is not None and return_verified:
            await confirm_payment(db, r, "return", now)
        order = await db[COL].find_one({"_id": order["_id"]}) or order
    order = await expire_if_stale(db, gw, order, now)
    askable = order["status"] in ("pending", "review") or (
        order["status"] == "expired" and order["createdAt"] > now - LATE_QUERY_WINDOW
    )
    if gw is not None and askable and await _claim_query(db, order, now):
        key, until = _hour(now)
        if await hit(db, f"pay:query:{actor['id']}:{key}", settings.payment_queries_per_hour, until):
            await _query_and_confirm(db, gw, order, now)
        order = await db[COL].find_one({"_id": order["_id"]}) or order
    return ok(_sync_view(order, return_verified))


# ---------------------------------------------------------------- cổng giả lập (chỉ chế độ `fake`)


async def _fake_order(db: AsyncDatabase[Doc], actor: CurrentUser, txn_ref: str) -> Doc | None:
    if effective_payment_provider(settings) != "fake" or not vnpay.TXN_REF_RE.fullmatch(txn_ref):
        return None
    student = await _student(db, actor)
    if student is None:
        return None
    order = await db[COL].find_one({"txnRef": txn_ref, "studentId": student["_id"]})
    return order if order is not None and order.get("provider") == "fake" else None


async def get_fake_order(db: AsyncDatabase[Doc], actor: CurrentUser, txn_ref: str) -> Doc:
    """`GET /me/payments/fake/{ref}` — trang cổng giả lập. Chế độ ≠ fake / lệnh của người khác → 404."""
    order = await _fake_order(db, actor, txn_ref)
    if order is None:
        return err("Không tìm thấy giao dịch.", "NOT_FOUND")
    return ok(
        {
            "txnRef": order["txnRef"],
            "amount": order["amount"],
            "orderInfo": order["orderInfo"],
            "status": order["status"],
            "expiresAt": iso_js(order["expiresAt"]),
        }
    )


async def complete_fake_payment(
    db: AsyncDatabase[Doc], actor: CurrentUser, txn_ref: str, outcome: FakeOutcome, now: datetime
) -> Doc:
    """`POST /me/payments/fake/{ref}/complete` — ghi "sổ VNPay" giả → dựng chuỗi trả về ĐÃ KÝ → (trừ `success_no_ipn`)
    gọi `handle_ipn` trong tiến trình như VNPay gọi IPN. Bấm lại → cùng kết quả (idempotent)."""
    order = await _fake_order(db, actor, txn_ref)
    cfg = payment_gateway_config(settings)
    if order is None or cfg is None:
        return err("Không tìm thấy giao dịch.", "NOT_FOUND")
    record: Doc = {
        "_id": txn_ref,
        "outcome": outcome,
        "amount": order["amount"],
        "transactionNo": str(10_000_000 + secrets.randbelow(89_999_999)),
        "payDate": vnpay.vn_time(now),
        "createdAt": _ms(now),
    }
    try:
        await db["fake_gateway_txns"].insert_one(record)
    except PyMongoError as e:
        if not is_duplicate_key(e):
            raise
        record = await db["fake_gateway_txns"].find_one({"_id": txn_ref}) or record
    query = fake_return_query(cfg.tmn_code, cfg.secret, order, record)
    if record["outcome"] != "success_no_ipn":
        await handle_ipn(db, query, now)
    return ok({"returnQuery": query})
