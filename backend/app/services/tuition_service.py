"""HỌC PHÍ — sổ cái TÍNH, không ghi (Gđ 14). P2 (T14.02): CHỈ ĐỌC — phiếu báo của SV + công nợ của Phòng Đào tạo + CSV.

phải thu(SV, HK) = Σ `Enrollment.credits` × `HK.tuitionPerCredit` · đã thu = Σ lệnh đã trả · đã hoàn = Σ lần hoàn tay
· **số dư = phải thu − đã thu + đã hoàn** (> 0 còn nợ · 0 đủ · < 0 thừa, chờ hoàn).

Tính TẠI LÚC ĐỌC từ Enrollment hiện có → KHÔNG thêm 1 lệnh DB nào vào transaction đăng ký / hủy / đôn chỗ / phân bổ /
hủy lớp (lõi đăng ký không đổi; PĐT hủy lớp tự thành giảm phải thu). Tín chỉ lấy từ `Enrollment.credits` (lưu lặp
lúc đăng ký) —
cùng nguồn cho từng dòng và cho tổng, PĐT sửa số TC học phần về sau không làm phiếu lệch tổng. P2 chưa có kênh thu ⇒ đã
thu = đã hoàn = 0; P3 nối vào `_totals` mà không đổi chữ ký.
KHÔNG import lõi đăng ký / hủy lớp (chỉ ĐỌC collection của chúng).
"""

import asyncio
import logging
from datetime import datetime, timedelta
from typing import Literal

from bson import ObjectId
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.database import AsyncDatabase
from pymongo.errors import PyMongoError

from app.core.config import effective_payment_provider, settings
from app.core.db import Doc, with_transaction
from app.core.result import err, ok
from app.domain.money import format_vnd
from app.domain.tuition import tuition_view
from app.schemas.admin import TuitionRefundInput
from app.schemas.auth import CurrentUser
from app.schemas.common import iso_js, paginated, to_object_id
from app.services.admin_common import audit
from app.services.notification_service import notification_doc

logger = logging.getLogger("lo_trinh")

TuitionLoc = Literal["tat-ca", "con-no", "da-du", "thua", "doi-soat"]
LOC_STATUS: dict[str, str] = {"con-no": "owing", "da-du": "settled", "thua": "credit"}
EXPORT_LIMIT = 5_000
HISTORY_LIMIT = 20
RESUME_MARGIN = timedelta(minutes=2)  # ≡ payment_service: "tiếp tục thanh toán" chỉ khi còn > 2′


def ledger(credits: int, price: int, paid: int = 0, refunded: int = 0) -> Doc:
    """Sổ cái 1 SV trong 1 học kỳ — hàm thuần, số nguyên VNĐ."""
    due = credits * price
    balance = due - paid + refunded
    status = "owing" if balance > 0 else "credit" if balance < 0 else "settled"
    return {"credits": credits, "due": due, "paid": paid, "refunded": refunded, "balance": balance, "status": status}


async def _group_sum(
    db: AsyncDatabase[Doc], collection: str, match: Doc, field: str, session: AsyncClientSession | None
) -> list[Doc]:
    pipeline: list[Doc] = [{"$match": match}, {"$group": {"_id": "$studentId", "v": {"$sum": f"${field}"}}}]
    return await (await db[collection].aggregate(pipeline, session=session)).to_list()


async def totals_for(
    db: AsyncDatabase[Doc],
    semester_id: ObjectId,
    student_ids: list[ObjectId] | None = None,
    session: AsyncClientSession | None = None,
) -> dict[str, Doc]:
    """`str(studentId)` → {credits, paid, refunded} — HỢP 3 tập khóa (Enrollment ∪ lệnh `paid` ∪ hoàn): SV đã
    trả mà bị hủy hết lớp vẫn có hàng "thừa" (RT12). Lệnh `review`/`pending`/`expired`/`failed` KHÔNG tính đã thu.
    Trong session: chạy
    TUẦN TỰ (không gather)."""
    match: Doc = {"semesterId": semester_id}
    if student_ids is not None:
        match["studentId"] = {"$in": student_ids}
    enrolled = await _group_sum(db, "enrollments", match, "credits", session)
    paid = await _group_sum(db, "tuitionpayments", {**match, "status": "paid"}, "amount", session)
    refunded = await _group_sum(db, "tuitionrefunds", match, "amount", session)
    out: dict[str, Doc] = {}
    for key, rows in (("credits", enrolled), ("paid", paid), ("refunded", refunded)):
        for r in rows:
            out.setdefault(str(r["_id"]), {"credits": 0, "paid": 0, "refunded": 0})[key] = int(r["v"])
    return out


_totals = totals_for  # tên cũ (P2)


def _brief(d: Doc) -> Doc:
    return {
        "id": str(d["_id"]),
        "code": d["code"],
        "name": d["name"],
        "isCurrent": bool(d.get("isCurrent")),
        **tuition_view(d),
    }


def _priced(d: Doc | None) -> bool:
    return d is not None and d.get("tuitionPerCredit") is not None


def pick_semester(priced: list[Doc], current: Doc | None) -> Doc | None:
    """Học kỳ mặc định: học kỳ hiện tại nếu đã có đơn giá → học kỳ có đơn giá mới nhất → học kỳ hiện tại (chưa
    công bố)."""
    if current is not None and _priced(current):
        return current
    if priced:
        return priced[0]
    return current


async def _resolve(db: AsyncDatabase[Doc], semester_id: str | None) -> tuple[Doc | None, list[Doc]] | None:
    """(học kỳ được chọn, học kỳ có đơn giá — mới nhất trước). `semester_id` lạ / không có → None (NOT_FOUND)."""
    priced_cursor = db["semesters"].find({"tuitionPerCredit": {"$type": "number"}}).sort("startDate", -1)
    if semester_id:
        oid = to_object_id(semester_id)
        if oid is None:
            return None
        target, priced, current = await asyncio.gather(
            db["semesters"].find_one({"_id": oid}),
            priced_cursor.to_list(),
            db["semesters"].find_one({"isCurrent": True}),
        )
        return (target, _with_current(priced, current)) if target is not None else None
    current, priced = await asyncio.gather(db["semesters"].find_one({"isCurrent": True}), priced_cursor.to_list())
    return pick_semester(priced, current), _with_current(priced, current)


def _with_current(priced: list[Doc], current: Doc | None) -> list[Doc]:
    """Ô chọn luôn có học kỳ HIỆN TẠI (kể cả chưa có đơn giá — PĐT thấy "chưa có đơn giá"; review L7)."""
    if current is None or any(d["_id"] == current["_id"] for d in priced):
        return priced
    return sorted([*priced, current], key=lambda d: d["startDate"], reverse=True)


# ---------------------------------------------------------------- sinh viên: phiếu báo


async def get_my_tuition(
    db: AsyncDatabase[Doc], actor: CurrentUser, semester_id: str | None, now: datetime
) -> Doc | None:
    """`GET /me/tuition` — theo PHIÊN (không nhận mã SV). None = không có hồ sơ SV / học kỳ không tồn tại → 404."""
    user_id = to_object_id(actor["id"])
    if user_id is None:
        return None
    student, resolved = await asyncio.gather(
        db["students"].find_one({"userId": user_id}, {"_id": 1}), _resolve(db, semester_id)
    )
    if student is None or resolved is None:
        return None
    semester, priced = resolved
    base: Doc = {
        "semester": _brief(semester) if semester is not None else None,
        "semesters": [_brief(d) for d in priced],
        "serverNow": iso_js(now),
    }
    mode = effective_payment_provider(settings)
    if semester is None or not _priced(semester):
        return {
            **base,
            "published": False,
            "items": [],
            "ledger": ledger(0, 0),
            "overdue": False,
            "payments": [],
            "refunds": [],
            "payment": {"mode": mode, "pending": None, "review": False},
        }

    price: int = semester["tuitionPerCredit"]
    sid = student["_id"]
    scope: Doc = {"studentId": sid, "semesterId": semester["_id"]}
    enrollments, totals, orders, refunds, review = await asyncio.gather(
        db["enrollments"].find(scope, {"classSectionId": 1, "courseId": 1, "credits": 1}).to_list(),
        totals_for(db, semester["_id"], [sid]),
        db["tuitionpayments"].find(scope).sort("createdAt", -1).limit(HISTORY_LIMIT).to_list(),
        db["tuitionrefunds"].find(scope).sort("at", -1).limit(HISTORY_LIMIT).to_list(),
        db["tuitionpayments"].find_one(
            {**scope, "status": "review"}, {"_id": 1}
        ),  # không chỉ 20 lệnh gần nhất (review L2)
    )
    sections, courses = await asyncio.gather(
        db["classsections"].find({"_id": {"$in": [e["classSectionId"] for e in enrollments]}}, {"code": 1}).to_list(),
        db["courses"].find({"_id": {"$in": [e["courseId"] for e in enrollments]}}, {"code": 1, "name": 1}).to_list(),
    )
    section_by = {s["_id"]: s for s in sections}
    course_by = {c["_id"]: c for c in courses}
    items: list[Doc] = []
    for e in enrollments:
        course = course_by.get(e["courseId"]) or {}
        section = section_by.get(e["classSectionId"]) or {}
        credits = int(e["credits"])
        items.append(
            {
                "courseCode": course.get("code", "?"),
                "courseName": course.get("name", ""),
                "sectionCode": section.get("code", "?"),
                "credits": credits,
                "amount": credits * price,
            }
        )
    items.sort(key=lambda i: (i["courseCode"], i["sectionCode"]))
    t = totals.get(str(sid), {"credits": 0, "paid": 0, "refunded": 0})
    # tín chỉ lấy từ CHÍNH danh sách dòng (cùng 1 lần đọc) → Σ dòng luôn = tổng dù SV đăng ký/hủy chen giữa (review L3)
    book = ledger(sum(i["credits"] for i in items), price, t["paid"], t["refunded"])
    due_at: datetime | None = semester.get("tuitionDueAt")
    overdue = due_at is not None and now > due_at and book["balance"] > 0
    pending = next((o for o in orders if o["status"] == "pending"), None)
    resumable = (
        pending is not None
        and mode != "off"  # đã tắt tạo lệnh → không mời "Tiếp tục thanh toán" (review M1)
        and pending["amount"] == book["balance"]
        and now < pending["expiresAt"] - RESUME_MARGIN
    )
    payment: Doc = {
        "mode": mode,
        "review": review is not None,
        "pending": None
        if pending is None
        else {
            "txnRef": pending["txnRef"],
            "amount": pending["amount"],
            "expiresAt": iso_js(pending["expiresAt"]),
            "resumable": resumable,
            "payUrl": pending.get("payUrl", "") if resumable else "",
        },
    }
    return {
        **base,
        "published": True,
        "items": items,
        "ledger": book,
        "overdue": overdue,
        "payments": [_payment_view(o) for o in orders],
        "refunds": [{"amount": r["amount"], "at": iso_js(r["at"]), "note": r.get("note", "")} for r in refunds],
        "payment": payment,
    }


def _payment_view(o: Doc) -> Doc:
    return {
        "txnRef": o["txnRef"],
        "amount": o["amount"],
        "status": o["status"],
        "createdAt": iso_js(o["createdAt"]),
        "paidAt": iso_js(o["paidAt"]) if o.get("paidAt") else None,
        "late": bool(o.get("late")),
    }


# ---------------------------------------------------------------- Phòng Đào tạo: công nợ + CSV


async def _account_rows(db: AsyncDatabase[Doc], semester: Doc) -> list[Doc]:
    """Mọi SV có phát sinh trong học kỳ, đã tính sổ — sắp số dư giảm dần rồi mã SV."""
    price: int = semester["tuitionPerCredit"]
    totals = await totals_for(db, semester["_id"])
    ids = [ObjectId(k) for k in totals]
    review_rows = await (
        await db["tuitionpayments"].aggregate(
            [
                {"$match": {"semesterId": semester["_id"], "status": "review"}},
                {"$group": {"_id": "$studentId", "n": {"$sum": 1}}},
            ]
        )
    ).to_list()
    review_by = {str(r["_id"]): int(r["n"]) for r in review_rows}
    ids += [r["_id"] for r in review_rows if str(r["_id"]) not in totals]
    for r in review_rows:
        totals.setdefault(str(r["_id"]), {"credits": 0, "paid": 0, "refunded": 0})
    students = await (
        db["students"]
        .find({"_id": {"$in": ids}}, {"studentCode": 1, "fullName": 1, "cohort": 1, "majorId": 1})
        .to_list()
    )
    majors = (
        await db["majors"].find({"_id": {"$in": list({s.get("majorId") for s in students})}}, {"code": 1}).to_list()
    )
    major_by = {m["_id"]: m["code"] for m in majors}
    rows: list[Doc] = []
    for s in students:
        t = totals[str(s["_id"])]
        rows.append(
            {
                "studentId": str(s["_id"]),
                "studentCode": s["studentCode"],
                "fullName": s["fullName"],
                "cohort": s.get("cohort"),
                "majorCode": major_by.get(s.get("majorId"), ""),
                **ledger(t["credits"], price, t["paid"], t["refunded"]),
                "review": review_by.get(str(s["_id"]), 0),
            }
        )
    rows.sort(key=lambda r: (-r["balance"], r["studentCode"]))
    # Hàng "thừa": mã lệnh + mã GD VNPay đã trả → hộp hoàn tay nhắc "hoàn về ĐÚNG nguồn đã thanh toán" (1 lệnh DB)
    credit_ids = [ObjectId(r["studentId"]) for r in rows if r["balance"] < 0]
    if credit_ids:
        paid = await (
            db["tuitionpayments"]
            .find(
                {"semesterId": semester["_id"], "status": "paid", "studentId": {"$in": credit_ids}},
                {"studentId": 1, "txnRef": 1, "gateway.transactionNo": 1},
            )
            .sort("paidAt", 1)
            .to_list()
        )
        refs: dict[str, list[Doc]] = {}
        for p in paid:
            tx_no = (p.get("gateway") or {}).get("transactionNo", "")
            refs.setdefault(str(p["studentId"]), []).append({"txnRef": p["txnRef"], "transactionNo": tx_no})
        for r in rows:
            if r["balance"] < 0:
                r["paidRefs"] = refs.get(r["studentId"], [])
    return rows


def _summary(rows: list[Doc]) -> Doc:
    count = {"owing": 0, "settled": 0, "credit": 0}
    for r in rows:
        count[r["status"]] += 1
    count["review"] = sum(1 for r in rows if r.get("review"))
    return {
        "due": sum(r["due"] for r in rows),
        "paid": sum(r["paid"] for r in rows),
        "refunded": sum(r["refunded"] for r in rows),
        "owing": sum(r["balance"] for r in rows if r["balance"] > 0),
        "credit": -sum(r["balance"] for r in rows if r["balance"] < 0),
        "students": {"total": len(rows), **count},
    }


EMPTY_SUMMARY: Doc = _summary([])


async def list_tuition_accounts(
    db: AsyncDatabase[Doc], semester_id: str | None, q: str, loc: TuitionLoc, page: int, page_size: int
) -> Doc | None:
    """`GET /admin/tuition`. `summary` = tổng TOÀN học kỳ (không theo lọc/trang). None = học kỳ không tồn tại → 404."""
    resolved = await _resolve(db, semester_id)
    if resolved is None:
        return None
    semester, priced = resolved
    head: Doc = {"semester": _brief(semester) if semester else None, "semesters": [_brief(d) for d in priced]}
    if semester is None or not _priced(semester):
        return {**head, "published": False, "summary": EMPTY_SUMMARY, **paginated([], 0, page, page_size)}
    rows = await _account_rows(db, semester)
    summary = _summary(rows)
    if loc == "doi-soat":
        rows = [r for r in rows if r["review"]]
    elif loc != "tat-ca":
        rows = [r for r in rows if r["status"] == LOC_STATUS[loc]]
    needle = q.strip().casefold()
    if needle:  # từ khóa là CHỮ (không phải biểu thức) — so trên mã SV + họ tên, không phân biệt hoa thường
        rows = [r for r in rows if needle in r["studentCode"].casefold() or needle in r["fullName"].casefold()]
    start = (page - 1) * page_size
    return {
        **head,
        "published": True,
        "summary": summary,
        **paginated(rows[start : start + page_size], len(rows), page, page_size),
    }


async def export_tuition_accounts(db: AsyncDatabase[Doc], semester_id: str | None) -> Doc | None:
    """`GET /admin/tuition/export` — mọi hàng (trần 5.000) của `tat-ca`, cùng `_totals` với trang công nợ."""
    resolved = await _resolve(db, semester_id)
    if resolved is None:
        return None
    semester, _ = resolved
    if semester is None or not _priced(semester):
        return {"semester": _brief(semester) if semester else None, "published": False, "items": [], "truncated": False}
    rows = await _account_rows(db, semester)
    return {
        "semester": _brief(semester),
        "published": True,
        "items": rows[:EXPORT_LIMIT],
        "truncated": len(rows) > EXPORT_LIMIT,
    }


# ---------------------------------------------------------------- PĐT: đánh dấu đã hoàn tay (Gđ 14, P3)


async def mark_refund(db: AsyncDatabase[Doc], actor: CurrentUser, data: TuitionRefundInput, now: datetime) -> Doc:
    """`POST /admin/tuition/refunds` — ghi nhận PĐT ĐÃ hoàn tay phần thừa (về đúng nguồn đã trả). Transaction: `$inc
    students.enrollmentRevision` ĐẦU TIÊN (khóa theo SV dùng chung với đăng ký/hủy) → tính lại sổ TRONG session →
    số thừa
    phải đúng bằng số PĐT đang xem → ghi lần hoàn + nhật ký + thông báo (đúng 1)."""
    sid, sem_id = to_object_id(data.studentId), to_object_id(data.semesterId)
    semester = await db["semesters"].find_one({"_id": sem_id}) if sem_id else None
    student = await db["students"].find_one({"_id": sid}, {"userId": 1, "studentCode": 1}) if sid else None
    if semester is None or student is None or semester.get("tuitionPerCredit") is None:
        return err("Không tìm thấy sinh viên / học kỳ.", "NOT_FOUND")
    ts = now.replace(microsecond=now.microsecond // 1000 * 1000)
    refund_id = ObjectId()

    async def tx(s: AsyncClientSession) -> Doc:
        await db["students"].update_one({"_id": student["_id"]}, {"$inc": {"enrollmentRevision": 1}}, session=s)
        t = (await totals_for(db, semester["_id"], [student["_id"]], session=s)).get(str(student["_id"]))
        t = t or {"credits": 0, "paid": 0, "refunded": 0}
        book = ledger(t["credits"], int(semester["tuitionPerCredit"]), t["paid"], t["refunded"])
        if book["balance"] >= 0:
            return err("Sinh viên không có khoản nộp thừa để hoàn.", "NOTHING_TO_REFUND")
        if data.expectedAmount != -book["balance"]:
            return err("Số tiền thừa vừa thay đổi — tải lại trang để xem số mới.", "PREVIEW_STALE")
        amount = -int(book["balance"])
        cursor = db["tuitionpayments"].find(
            {"studentId": student["_id"], "semesterId": semester["_id"], "status": "paid"}, {"txnRef": 1}, session=s
        )
        refs = [d["txnRef"] async for d in cursor]
        doc = {
            "_id": refund_id,
            "studentId": student["_id"],
            "semesterId": semester["_id"],
            "amount": amount,
            "paymentRefs": refs,
            "note": data.note,
            "at": ts,
            "by": to_object_id(actor["id"]),
            "byUsername": actor["username"],
        }
        await db["tuitionrefunds"].insert_one(doc, session=s)
        meta = {
            "studentCode": student["studentCode"],
            "semesterCode": semester["code"],
            "amount": amount,
            "txnRefs": refs,
            "note": data.note,
        }
        await db["auditlogs"].insert_one(
            audit(actor, "admin.tuition_refund", "TuitionRefund", refund_id, meta, ts), session=s
        )
        body = f"Học kỳ {semester['code']}. Tiền hoàn về đúng tài khoản/thẻ đã thanh toán."
        if data.note:
            body += f" Ghi chú: {data.note}"
        await db["notifications"].insert_one(
            notification_doc(
                student["userId"],
                "tuition.refunded",
                f"Phòng Đào tạo đã hoàn {format_vnd(amount)} học phí",
                now=ts,
                body=body,
                href="/sinh-vien/hoc-phi",
            ),
            session=s,
        )
        return ok({"id": str(refund_id), "amount": amount})

    try:
        return await with_transaction(tx)
    except PyMongoError:
        logger.exception("[mark_refund]")
        return err("Không ghi nhận được lần hoàn. Vui lòng thử lại.")
