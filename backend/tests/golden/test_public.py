"""Golden master gói A (cổng công khai): mọi hàm đọc Python == bản TS trên dữ liệu demo (khách, không đăng nhập)."""

from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import Any

import pytest

from app.core.db import Doc, get_database
from app.services import public_service as svc
from tests.golden.compare import GOLDEN_DIR, assert_golden, load_golden

pytestmark = [pytest.mark.golden, pytest.mark.seeded]

type Runner = Callable[[Any, list[Any]], Awaitable[Any]]

RUNNERS: dict[str, Runner] = {
    "listNews": lambda db, a: svc.list_news(db, a[0]["category"], a[0]["q"], a[0]["page"]),
    "getNewsBySlug": lambda db, a: svc.get_news_by_slug(db, a[0]),
    "relatedNews": lambda db, a: svc.related_news(db, a[0], a[1]),
    "latestNewsByCategory": lambda db, a: svc.latest_news_by_category(db, a[0]),
    "currentRegistrationPeriods": lambda db, a: svc.current_registration_periods(db),
    "listPrograms": lambda db, a: svc.list_programs(db),
    "getPublicCurriculum": lambda db, a: svc.get_public_curriculum(db, a[0]),
    "listFaculties": lambda db, a: svc.list_faculties(db),
}

# listRegulations: giữ ở TS (chỉ đọc tệp JSON tĩnh data/ntt/regulations.json, không có DB/logic)
CASES = sorted(p.stem for p in (GOLDEN_DIR / "public").glob("*.json") if not p.stem.startswith("listRegulations"))


# Phụ thuộc THỜI ĐIỂM seed (đợt mở = lúc seed − 24 giờ) → bỏ khi so; id so theo nhãn chuẩn hóa → so được cả sau khi
# seed lại (dữ liệu công khai là tin/khoa/ngành thu thập sẵn — tất định)
SEED_TIME_FIELDS = (("periods", "*", "openAt"),)


@pytest.mark.parametrize("name", CASES)
async def test_public_matches_typescript(name: str) -> None:
    golden = load_golden("public", name)
    db: Any = get_database()
    out: Doc | Any = await RUNNERS[golden["fn"]](db, golden["args"])
    await assert_golden(db, golden, out, ignore=SEED_TIME_FIELDS)


def test_cases_cover_every_golden_file() -> None:
    assert len(CASES) == len(list(Path(GOLDEN_DIR / "public").glob("*.json"))) - 1
