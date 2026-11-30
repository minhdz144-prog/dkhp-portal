"""T14.02 — công nợ học phí của Phòng Đào tạo (Gđ 14, P2 — CHỈ ĐỌC): `GET /admin/tuition` + `/admin/tuition/export`.

`summary` là tổng TOÀN học kỳ (không theo trang/lọc/từ khóa — TM6); `items` lọc `loc` + `q` + phân trang, sắp số dư giảm
dần rồi mã SV; CSV = mọi hàng của `tat-ca`.
"""

from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase

from app.core.db import Doc
from tests.admin.conftest import Api

PRICE = 1_000_000
CREDITS = [3, 5, 2, 8, 6, 4, 7, 1, 9, 3, 5, 2]  # 12 SV — 2 trang × 5 + 2


class Sem:
    def __init__(self, sid: ObjectId, codes: list[str], credits: dict[str, int]) -> None:
        self.id, self.codes, self.credits = sid, codes, credits


async def _semester(db: AsyncDatabase[Doc], code: str, **extra: Any) -> ObjectId:
    start = datetime(2027, 2, 1, tzinfo=UTC)
    doc = {
        "code": code,
        "name": f"HK {code}",
        "academicYear": "2026-2027",
        "term": 2,
        "minCredits": 6,
        "maxCredits": 25,
        "isCurrent": False,
        "startDate": start,
        "endDate": start + timedelta(days=120),
        **extra,
    }
    return (await db["semesters"].insert_one(doc)).inserted_id


@pytest.fixture(scope="module")
async def sem(db_test: AsyncDatabase[Doc]) -> Sem:
    sid = await _semester(db_test, "ZZF-HP-1", tuitionPerCredit=PRICE)
    other = await _semester(db_test, "ZZF-HP-2", tuitionPerCredit=PRICE)
    major = (await db_test["majors"].insert_one({"code": "ZZF7480103", "name": "Ngành ZZF"})).inserted_id
    codes: list[str] = []
    credits: dict[str, int] = {}
    for i, tc in enumerate(CREDITS):
        code = f"ZZF{i:06d}"
        name = "Nguyễn Văn Đặc Biệt" if i == 4 else f"Sinh viên công nợ {i}"
        st = (
            await db_test["students"].insert_one(
                {
                    "userId": ObjectId(),
                    "studentCode": code,
                    "fullName": name,
                    "majorId": major,
                    "cohort": 2024,
                    "status": "dang-hoc",
                    "enrollmentRevision": 0,
                }
            )
        ).inserted_id
        # chia tín chỉ thành 2 Enrollment để kiểm phép cộng
        for part in (tc // 2, tc - tc // 2):
            if part:
                await db_test["enrollments"].insert_one(
                    {
                        "studentId": st,
                        "semesterId": sid,
                        "classSectionId": ObjectId(),
                        "courseId": ObjectId(),
                        "credits": part,
                    }
                )
        codes.append(code)
        credits[code] = tc
    # 1 SV chỉ có Enrollment ở học kỳ KHÁC → không có mặt trong công nợ học kỳ này
    stray = (
        await db_test["students"].insert_one(
            {"userId": ObjectId(), "studentCode": "ZZF999999", "fullName": "Lạc", "majorId": major, "cohort": 2024}
        )
    ).inserted_id
    await db_test["enrollments"].insert_one({"studentId": stray, "semesterId": other, "credits": 3})
    return Sem(sid, codes, credits)


async def test_l6_summary_is_whole_semester(admin: Api, sem: Sem) -> None:
    res = await admin.call("GET", f"/admin/tuition?semesterId={sem.id}&pageSize=5")
    assert res["ok"], res
    d = res["data"]
    total_due = sum(CREDITS) * PRICE
    assert d["published"] is True and d["semester"]["code"] == "ZZF-HP-1"
    assert d["summary"] == {
        "due": total_due,
        "paid": 0,
        "refunded": 0,
        "owing": total_due,
        "credit": 0,
        "students": {"total": 12, "owing": 12, "settled": 0, "credit": 0, "review": 0},
    }
    assert d["total"] == 12 and d["pageCount"] == 3 and len(d["items"]) == 5
    # số dư giảm dần rồi mã SV
    expected = sorted(sem.codes, key=lambda c: (-sem.credits[c], c))
    pages = [d["items"]]
    for p in (2, 3):
        pages.append(
            (await admin.call("GET", f"/admin/tuition?semesterId={sem.id}&pageSize=5&page={p}"))["data"]["items"]
        )
    got = [r["studentCode"] for page in pages for r in page]
    assert got == expected
    first = d["items"][0]
    assert ObjectId.is_valid(first.pop("studentId")) and first.pop("review") == 0  # P3: hộp hoàn tay + đối soát
    assert first == {
        "studentCode": expected[0],
        "fullName": "Sinh viên công nợ 8",
        "cohort": 2024,
        "majorCode": "ZZF7480103",
        "credits": 9,
        "due": 9_000_000,
        "paid": 0,
        "refunded": 0,
        "balance": 9_000_000,
        "status": "owing",
    }


async def test_l6_filters_keep_summary(admin: Api, sem: Sem) -> None:
    base = (await admin.call("GET", f"/admin/tuition?semesterId={sem.id}"))["data"]["summary"]
    for loc, n in (("tat-ca", 12), ("con-no", 12), ("da-du", 0), ("thua", 0)):
        d = (await admin.call("GET", f"/admin/tuition?semesterId={sem.id}&loc={loc}"))["data"]
        assert d["total"] == n, loc
        assert d["summary"] == base, loc  # TM6: tổng KHÔNG theo lọc
    by_code = (await admin.call("GET", f"/admin/tuition?semesterId={sem.id}&q=zzf000003"))["data"]
    assert [r["studentCode"] for r in by_code["items"]] == ["ZZF000003"] and by_code["summary"] == base
    by_name = (await admin.call("GET", f"/admin/tuition?semesterId={sem.id}&q=đặc biệt"))["data"]
    assert [r["studentCode"] for r in by_name["items"]] == ["ZZF000004"]
    regex = (await admin.call("GET", f"/admin/tuition?semesterId={sem.id}&q=.*"))["data"]
    assert regex["total"] == 0  # từ khóa là CHỮ, không phải biểu thức


async def test_l6_unpublished_and_unknown(admin: Api, db_test: AsyncDatabase[Doc]) -> None:
    plain = await _semester(db_test, "ZZF-HP-0")
    d = (await admin.call("GET", f"/admin/tuition?semesterId={plain}"))["data"]
    assert d["published"] is False and d["items"] == [] and d["total"] == 0
    for bad in (str(ObjectId()), "abc"):
        res = await admin.call("GET", f"/admin/tuition?semesterId={bad}")
        assert res["ok"] is False and res["code"] == "NOT_FOUND"
    assert (await admin.raw("GET", f"/admin/tuition?semesterId={plain}&loc=la")).status_code == 422


async def test_l7_export_has_every_row(admin: Api, sem: Sem) -> None:
    res = await admin.call("GET", f"/admin/tuition/export?semesterId={sem.id}")
    assert res["ok"], res
    d = res["data"]
    assert d["semester"]["code"] == "ZZF-HP-1" and d["truncated"] is False
    assert len(d["items"]) == 12
    assert sum(r["due"] for r in d["items"]) == sum(CREDITS) * PRICE


async def test_semester_options_always_include_current(admin: Api, db_test: AsyncDatabase[Doc]) -> None:
    """Review 29/11 (L7): học kỳ hiện tại chưa có đơn giá vẫn có trong ô chọn (để PĐT thấy "chưa có đơn giá")."""
    d = (await admin.call("GET", "/admin/tuition"))["data"]
    current = await db_test["semesters"].find_one({"isCurrent": True})
    if current is not None:
        assert str(current["_id"]) in {s["id"] for s in d["semesters"]}
