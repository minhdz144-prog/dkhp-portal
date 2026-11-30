"""Seed Python (T6.06) tạo ĐÚNG dữ liệu demo như seed TS cũ.

1. mulberry32 + tên + xếp lịch: so từng số với bộ đối chiếu do CHÍNH code TS sinh (`tests/fixtures/mulberry32.json`,
   tạo bằng `scripts/seed/*.ts` trước khi xóa) — `normal()` so tới 1e-12 (log/cos của V8 và libm có thể lệch 1 ulp).
2. Dữ liệu sau seed (đánh dấu `seeded`, chạy sau `npm run seed`): dấu vân tay từng collection khớp bản chụp từ seed TS
   (`tests/fixtures/seed_digest.json`, `app/seed/digest.py`) + vài sự thật mà kịch bản test tay dựa vào.
   16/11: seed hết trùng giờ giảng viên (`app/seed/lecturers.py`) → CHỈ `classsections` chụp lại (4 lớp đổi GV; số bản
   ghi + kiểu giữ nguyên); 13 collection còn lại vẫn khớp bản chụp từ seed TS.
3. Bất biến: không GV nào dạy 2 lớp trùng giờ (seed TS gốc có 4 cặp).
"""

import json
import re
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest

from app.core.db import get_database
from app.seed import DEMO_ACCOUNTS, DEMO_PASSWORD
from app.seed.digest import compare, digest, snapshot
from app.seed.lecturers import assign_lecturers, lecturer_conflicts
from app.seed.names import vietnamese_name
from app.seed.random import Random
from app.seed.schedule import allocate_schedule

FIXTURES = Path(__file__).resolve().parent / "fixtures"
REPO = Path(__file__).resolve().parents[2]
CASES: list[dict[str, Any]] = json.loads((FIXTURES / "mulberry32.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize("case", CASES, ids=[str(c["seed"]) for c in CASES])
def test_mulberry32_matches_typescript(case: dict[str, Any]) -> None:
    r = Random(case["seed"])
    assert [r.next() for _ in case["next"]] == case["next"]  # chính xác từng bit
    assert [r.normal(7, 0.9) for _ in case["normal"]] == pytest.approx(case["normal"], rel=0, abs=1e-12)
    assert [r.int(1, 2) for _ in case["ints"]] == case["ints"]
    assert r.shuffle(list(range(24))) == case["shuffle"]
    assert [vietnamese_name(r) for _ in case["names"]] == case["names"]
    placed = allocate_schedule(
        [
            {"courseCode": "AA1001", "sectionNo": 1, "groups": ["g1@1", "g2@1"]},
            {"courseCode": "AA1001", "sectionNo": 2, "groups": ["g1@1", "g2@1"]},
            {"courseCode": "BB2002", "sectionNo": 1, "groups": ["g1@1"]},
            {"courseCode": "CC3003", "sectionNo": 1, "groups": ["g2@1"]},
        ],
        r,
    )
    got = [
        {
            "code": f"{p['courseCode']}-{p['sectionNo']}",
            "room": p["room"],
            **{k: p["block"][k] for k in ("day", "session")},
        }
        for p in placed
    ]
    assert got == case["placed"]
    assert r.next() == case["after"]  # cùng số lần gọi next() → chuỗi không bị lệch về sau


def _sec(code: str, day: int, start: int, weeks: list[int] | None = None) -> dict[str, Any]:
    slot = {"dayOfWeek": day, "startPeriod": start, "endPeriod": start + 2, "weeks": weeks or list(range(1, 16))}
    return {"code": code, "schedule": [slot]}


def test_assign_lecturers_keeps_round_robin_when_no_clash() -> None:
    """Không trùng giờ → GIỮ ĐÚNG cách chia xoay vòng của seed gốc (dữ liệu khác không đổi)."""
    sections = [_sec("A-01", 2, 1), _sec("B-01", 2, 1), _sec("C-01", 3, 1), _sec("D-01", 4, 1)]
    assert assign_lecturers(sections, ["gv1", "gv2"]) == ["gv1", "gv2", "gv1", "gv2"]


def test_assign_lecturers_moves_only_the_clashing_section_to_next_free_lecturer() -> None:
    """Lớp thứ 3 (gv1 theo vòng) trùng giờ lớp đầu của gv1 → sang GV kế tiếp đang rảnh (gv2 cũng bận → gv3)."""
    sections = [_sec("A-01", 2, 1), _sec("B-01", 2, 1), _sec("C-01", 2, 1), _sec("D-01", 5, 7)]
    got = assign_lecturers(sections, ["gv1", "gv2", "gv3"])
    assert got == ["gv1", "gv2", "gv3", "gv1"]
    assert lecturer_conflicts([{**s, "lecturerId": g} for s, g in zip(sections, got, strict=True)]) == []


def test_assign_lecturers_lets_the_class_listed_first_keep_its_lecturer() -> None:
    """Trùng giờ → lớp có MÃ đứng trước (đầu danh sách) giữ GV, dù xếp lịch sau (CS3901-01 / GE1002-01 của gv001)."""
    sections = [_sec("Z-01", 2, 1), _sec("Y-01", 3, 1), _sec("A-01", 2, 1)]
    assert assign_lecturers(sections, ["gv1", "gv2"]) == ["gv2", "gv2", "gv1"]


def test_lecturer_conflicts_uses_rule_3_overlap() -> None:
    """Cùng cách so của luật 3 (thứ + tiết chồng nhau + có tuần chung) — không trùng tuần thì không tính."""
    clash = [{**_sec("A-01", 2, 1), "lecturerId": "gv1"}, {**_sec("B-01", 2, 2), "lecturerId": "gv1"}]
    assert lecturer_conflicts(clash) == ["Trùng giờ giảng viên: A-01 và B-01"]
    other_weeks = [
        {**_sec("A-01", 2, 1, [1, 2, 3]), "lecturerId": "gv1"},
        {**_sec("B-01", 2, 1, [4, 5, 6]), "lecturerId": "gv1"},
    ]
    assert lecturer_conflicts(other_weeks) == []
    assert lecturer_conflicts([{**clash[0]}, {**clash[1], "lecturerId": "gv2"}]) == []


def test_assign_lecturers_fails_loudly_when_nobody_is_free() -> None:
    with pytest.raises(RuntimeError, match="B-01"):
        assign_lecturers([_sec("A-01", 2, 1), _sec("B-01", 2, 1)], ["gv1"])


def test_demo_accounts_match_login_page() -> None:
    """Tài khoản demo khai báo 2 nơi (trang đăng nhập TS + seed Python) → phải giống nhau."""
    ts = (REPO / "src/lib/demo-accounts.ts").read_text(encoding="utf-8")
    assert f'DEMO_PASSWORD = "{DEMO_PASSWORD}"' in ts
    found = re.findall(r'role: "(\w+)", username: "([^"]+)"', ts)
    assert sorted(found) == sorted((a["role"], a["username"]) for a in DEMO_ACCOUNTS)


# ---------------------------------------------------------------- dữ liệu sau seed (DB chính)


@pytest.mark.seeded
async def test_seeded_data_matches_typescript_seed() -> None:
    db: Any = get_database()
    if await db["auditlogs"].count_documents({}) or await db["notifications"].count_documents({}):
        pytest.skip("DB đã có thao tác sau lúc seed (nhật ký/thông báo) — chạy `npm run seed` rồi chạy lại test này")
    expected = json.loads((FIXTURES / "seed_digest.json").read_text(encoding="utf-8"))
    problems = compare(expected, digest(await snapshot(db)))
    assert not problems, "\n".join(problems)

    period = await db["registrationperiods"].find_one({})
    assert period is not None
    deadline = datetime(2026, 12, 31, 16, 59, tzinfo=UTC)  # 31/12/2026 23:59 giờ VN
    seeded_at = period["openAt"] + timedelta(hours=24)
    assert period["closeAt"] == max(deadline, seeded_at + timedelta(days=30)).replace(
        microsecond=period["closeAt"].microsecond
    )
    assert period["cancelDeadline"] == period["closeAt"] - timedelta(days=7)


@pytest.mark.seeded
async def test_seeded_tuition_only_on_current_semester() -> None:
    """Gđ 14 (S8): học kỳ hiện tại có đơn giá MINH HỌA + hạn nộp; học kỳ cũ không có khóa nào (API giữ nguyên)."""
    db: Any = get_database()
    current = await db["semesters"].find_one({"isCurrent": True})
    assert current is not None
    assert current["tuitionPerCredit"] == 1_000_000 and type(current["tuitionPerCredit"]) is int
    assert current["tuitionDueAt"] == datetime(2027, 3, 15, 16, 59, 59, tzinfo=UTC)  # 23:59:59 ngày 15/03/2027 giờ VN
    has_tuition = [{"tuitionPerCredit": {"$exists": True}}, {"tuitionDueAt": {"$exists": True}}]
    others = await db["semesters"].count_documents({"isCurrent": {"$ne": True}, "$or": has_tuition})
    assert others == 0


@pytest.mark.seeded
async def test_seeded_sections_have_no_lecturer_clash() -> None:
    """Bất biến dữ liệu demo (16/11): không GV nào dạy 2 lớp trùng giờ — đúng luật màn PĐT đang chặn khi tạo/sửa lớp.
    Seed TS gốc có 4 cặp (gồm GV demo gv001: CS3901-01 + GE1002-01, Thứ 2 tiết 1–3)."""
    db: Any = get_database()
    current = await db["semesters"].find_one({"isCurrent": True})
    assert current is not None
    sections = await db["classsections"].find({"semesterId": current["_id"]}).to_list()
    assert len(sections) > 0
    assert lecturer_conflicts(sections) == []


@pytest.mark.seeded
async def test_seeded_payment_collections_are_empty() -> None:
    """Gđ 14 (K3): seed KHÔNG tạo giao dịch học phí; 3 collection nằm trong WIPE (tệp dấu vân tay không so `EMPTY`)."""
    db: Any = get_database()
    if await db["auditlogs"].count_documents({}) or await db["notifications"].count_documents({}):
        pytest.skip("DB đã có thao tác sau lúc seed (nhật ký/thông báo) — chạy `npm run seed` rồi chạy lại test này")
    for name in ("tuitionpayments", "tuitionrefunds", "fake_gateway_txns"):
        assert await db[name].count_documents({}) == 0, name
