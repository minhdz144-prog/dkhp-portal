"""T14.01 — 2 ô học phí của học kỳ: "Đơn giá 1 tín chỉ" + "Hạn nộp học phí" (Gđ 14, P1).

Bất biến: học kỳ KHÔNG đặt đơn giá ⇒ tài liệu DB + phản hồi API KHÔNG có khóa mới (golden của học kỳ khác giữ nguyên).
3 trạng thái của khóa `tuitionPerCredit` trong thân PUT (`model_fields_set`): VẮNG = giữ nguyên giá cũ (form/tab/test cũ
không âm thầm xóa giá) · `null` = xóa (`$unset` cả 2 khóa) · số = đặt. `StrictInt`: kiểu `int` mặc định của Pydantic
nhận `"1000"`, `true` (lax) còn Zod thì không → bộ ca dùng chung `semester-tuition-vectors.json` chạy CẢ 2 phía.
"""

import json
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
from bson import ObjectId
from pydantic import ValidationError
from pymongo.asynchronous.database import AsyncDatabase

from app.core.db import Doc
from app.schemas.admin import SemesterInput
from app.services.registration_board_service import get_registration_board
from tests.admin.conftest import Api

VECTORS = json.loads((Path(__file__).parents[1] / "fixtures" / "semester-tuition-vectors.json").read_text("utf-8"))
CASES: list[dict[str, Any]] = VECTORS["cases"]
DUE = datetime(2027, 3, 15, 16, 59, 59, 999_000, tzinfo=UTC)  # 23:59:59.999 ngày 15/03/2027 giờ VN


def semester(year: str, **over: Any) -> dict[str, Any]:
    a, b = year.split("-")
    body = {
        "academicYear": year,
        "term": 1,
        "name": "",
        "startDate": f"{a}-09-01",
        "endDate": f"{b}-01-20",
        "minCredits": 10,
        "maxCredits": 20,
        "isCurrent": False,
    }
    return {**body, **over}


async def _doc(db: AsyncDatabase[Doc], sid: str) -> Doc:
    doc = await db["semesters"].find_one({"_id": ObjectId(sid)})
    assert doc is not None
    return doc


# ---------------------------------------------------------------- S4: bộ ca dùng chung (TS ≡ Python)


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_shared_vectors(case: dict[str, Any]) -> None:
    body = {**VECTORS["base"], **case["input"]}
    if not case["ok"]:
        with pytest.raises(ValidationError):
            SemesterInput.model_validate(body)
        return
    parsed = SemesterInput.model_validate(body).model_dump()
    for key, value in (case.get("out") or {}).items():
        assert parsed[key] == value and type(parsed[key]) is type(value), (key, parsed[key], value)


def test_vectors_cover_the_plan() -> None:
    names = " ".join(c["name"] for c in CASES)
    for needle in ("−1", "10.000.001", "1.5", '"1000"', "true", "không có đơn giá", "2027-02-30", "0 hợp lệ", "vắng"):
        assert needle in names, needle


def test_absent_keys_are_not_in_fields_set() -> None:
    """Khóa vắng phân biệt được với `null` — nền của "vắng = giữ"."""
    absent = SemesterInput.model_validate(VECTORS["base"])
    cleared = SemesterInput.model_validate({**VECTORS["base"], "tuitionPerCredit": None, "tuitionDueDate": ""})
    assert "tuitionPerCredit" not in absent.model_fields_set
    assert "tuitionPerCredit" in cleared.model_fields_set and cleared.tuitionPerCredit is None


# ---------------------------------------------------------------- S1–S3, S7, S9: ghi


async def test_s1_create_with_price_and_due_date(admin: Api, db_test: AsyncDatabase[Doc]) -> None:
    res = await admin.call(
        "POST", "/admin/semesters", semester("2091-2092", tuitionPerCredit=1_250_000, tuitionDueDate="2027-03-15")
    )
    assert res["ok"], res
    doc = await _doc(db_test, res["data"]["id"])
    assert doc["tuitionPerCredit"] == 1_250_000 and type(doc["tuitionPerCredit"]) is int
    assert doc["tuitionDueAt"] == DUE


async def test_s2_create_without_price_has_no_new_keys(admin: Api, db_test: AsyncDatabase[Doc]) -> None:
    for i, extra in enumerate(({}, {"tuitionPerCredit": None, "tuitionDueDate": ""})):
        res = await admin.call("POST", "/admin/semesters", semester(f"208{i}-208{i + 1}", **extra))
        assert res["ok"], res
        doc = await _doc(db_test, res["data"]["id"])
        assert "tuitionPerCredit" not in doc and "tuitionDueAt" not in doc, extra


async def test_s3_clearing_price_unsets_both_keys(admin: Api, db_test: AsyncDatabase[Doc]) -> None:
    res = await admin.call(
        "POST", "/admin/semesters", semester("2093-2094", tuitionPerCredit=900_000, tuitionDueDate="2027-03-15")
    )
    sid = res["data"]["id"]
    upd = await admin.call(
        "PUT", f"/admin/semesters/{sid}", semester("2093-2094", tuitionPerCredit=None, tuitionDueDate="")
    )
    assert upd["ok"], upd
    doc = await _doc(db_test, sid)
    assert "tuitionPerCredit" not in doc and "tuitionDueAt" not in doc

    # Có đơn giá nhưng bỏ hạn nộp → chỉ gỡ hạn nộp
    await admin.call(
        "PUT", f"/admin/semesters/{sid}", semester("2093-2094", tuitionPerCredit=800_000, tuitionDueDate="2027-03-15")
    )
    await admin.call(
        "PUT", f"/admin/semesters/{sid}", semester("2093-2094", tuitionPerCredit=800_000, tuitionDueDate="")
    )
    doc = await _doc(db_test, sid)
    assert doc["tuitionPerCredit"] == 800_000 and "tuitionDueAt" not in doc


async def test_s9_put_without_new_keys_keeps_price(admin: Api, db_test: AsyncDatabase[Doc]) -> None:
    res = await admin.call(
        "POST", "/admin/semesters", semester("2089-2090", tuitionPerCredit=1_100_000, tuitionDueDate="2027-03-15")
    )
    sid = res["data"]["id"]
    upd = await admin.call("PUT", f"/admin/semesters/{sid}", semester("2089-2090", minCredits=12))  # như form/test cũ
    assert upd["ok"], upd
    doc = await _doc(db_test, sid)
    assert doc["minCredits"] == 12
    assert doc["tuitionPerCredit"] == 1_100_000 and doc["tuitionDueAt"] == DUE


async def test_s7_audit_before_has_old_price(admin: Api, db_test: AsyncDatabase[Doc]) -> None:
    res = await admin.call("POST", "/admin/semesters", semester("2087-2088", tuitionPerCredit=700_000))
    sid = res["data"]["id"]
    await admin.call("PUT", f"/admin/semesters/{sid}", semester("2087-2088", tuitionPerCredit=750_000))
    log = await db_test["auditlogs"].find_one({"targetId": ObjectId(sid), "action": "admin.update"})
    assert log is not None
    assert log["metadata"]["before"] == {
        "minCredits": 10,
        "maxCredits": 20,
        "isCurrent": False,
        "tuitionPerCredit": 700_000,
    }

    # Học kỳ cũ KHÔNG có đơn giá → `before` giữ nguyên dạng cũ (không có khóa mới)
    res2 = await admin.call("POST", "/admin/semesters", semester("2085-2086"))
    sid2 = res2["data"]["id"]
    await admin.call("PUT", f"/admin/semesters/{sid2}", semester("2085-2086", tuitionPerCredit=750_000))
    log2 = await db_test["auditlogs"].find_one({"targetId": ObjectId(sid2), "action": "admin.update"})
    assert log2 is not None and log2["metadata"]["before"] == {"minCredits": 10, "maxCredits": 20, "isCurrent": False}


async def test_s4_api_rejects_lax_values(admin: Api) -> None:
    for bad in (
        semester("2079-2080", tuitionPerCredit="1000"),
        semester("2079-2080", tuitionPerCredit=True),
        semester("2079-2080", tuitionPerCredit=1.5),
        semester("2079-2080", tuitionPerCredit=None, tuitionDueDate="2027-03-15"),
        semester("2079-2080", tuitionPerCredit=1000, tuitionDueDate="2027-02-30"),
    ):
        res = await admin.raw("POST", "/admin/semesters", bad)
        assert res.status_code == 422, bad


# ---------------------------------------------------------------- S5, S6: đọc


async def test_s5_list_semesters_has_keys_only_when_priced(admin: Api) -> None:
    await admin.call(
        "POST", "/admin/semesters", semester("2077-2078", tuitionPerCredit=1_000_000, tuitionDueDate="2027-03-15")
    )
    await admin.call("POST", "/admin/semesters", semester("2075-2076"))
    res = await admin.call("GET", "/admin/semesters?q=207&pageSize=100")
    rows = {r["academicYear"]: r for r in res["data"]["items"]}
    priced, plain = rows["2077-2078"], rows["2075-2076"]
    assert priced["tuitionPerCredit"] == 1_000_000 and priced["tuitionDueAt"] == "2027-03-15T16:59:59.999Z"
    assert "tuitionPerCredit" not in plain and "tuitionDueAt" not in plain


async def test_s6_registration_board_semester_keys(db_test: AsyncDatabase[Doc]) -> None:
    now = datetime(2027, 2, 1, tzinfo=UTC)
    priced = {
        "code": "ZZH-TUITION-1", "name": "HK có đơn giá", "academicYear": "2026-2027", "term": 2, "minCredits": 6,
        "maxCredits": 9, "isCurrent": False, "startDate": now, "endDate": now,
        "tuitionPerCredit": 1_000_000, "tuitionDueAt": DUE,
    }  # fmt: skip
    plain = {**{k: v for k, v in priced.items() if not k.startswith("tuition")}, "code": "ZZH-TUITION-2"}
    priced_id = (await db_test["semesters"].insert_one(priced)).inserted_id
    plain_id = (await db_test["semesters"].insert_one(plain)).inserted_id
    uid = ObjectId()
    await db_test["students"].insert_one(
        {"userId": uid, "studentCode": "ZZH000001", "fullName": "SV học phí", "majorId": ObjectId(), "cohort": 2024,
         "status": "dang-hoc", "enrollmentRevision": 0}
    )  # fmt: skip
    actor = {"id": str(uid), "name": "SV học phí", "username": "ZZH000001", "role": "student"}
    a = await get_registration_board(db_test, actor, now, priced_id)  # type: ignore[arg-type]
    b = await get_registration_board(db_test, actor, now, plain_id)  # type: ignore[arg-type]
    assert a is not None and b is not None
    assert a["semester"]["tuitionPerCredit"] == 1_000_000
    assert a["semester"]["tuitionDueAt"] == "2027-03-15T16:59:59.999Z"
    assert set(b["semester"]) == {"id", "code", "name", "minCredits", "maxCredits"}


async def test_s9b_put_price_without_due_date_key_keeps_due_date(admin: Api, db_test: AsyncDatabase[Doc]) -> None:
    """Review 29/11 (L2): "khóa vắng = giữ" áp cho CẢ hạn nộp — gửi đơn giá mà không gửi hạn nộp thì giữ hạn."""
    res = await admin.call(
        "POST", "/admin/semesters", semester("2073-2074", tuitionPerCredit=1_000_000, tuitionDueDate="2027-03-15")
    )
    sid = res["data"]["id"]
    body = {k: v for k, v in semester("2073-2074", tuitionPerCredit=1_200_000).items() if k != "tuitionDueDate"}
    assert (await admin.call("PUT", f"/admin/semesters/{sid}", body))["ok"]
    doc = await _doc(db_test, sid)
    assert doc["tuitionPerCredit"] == 1_200_000 and doc["tuitionDueAt"] == DUE
