"""Golden master: `get_registration_board` (Python) == `getRegistrationBoard` (TS) trên dữ liệu demo — SV 2451010001.

Golden chụp từ bản TS gốc (T6.00), GIỮ NGUYÊN sau khi hàm chuyển sang Python (`MIGRATED` trong capture.test.ts).
- Cùng lần seed với lúc chụp → so khớp CHÍNH XÁC từng trường.
- Đã seed lại (id đổi) → so theo id chuẩn hóa (`stable_ids`) + bỏ `period.period.openAt` (= lúc seed − 24 giờ).
  Cần chạy ngay sau `npm run seed` (trước E2E/test tay) để trạng thái đăng ký giống lúc chụp.
"""

import pytest

from app.core.db import get_database
from app.services.registration_board_service import get_registration_board
from tests.golden.compare import actor_of, assert_matches_golden, golden_now, load_golden, same_seed

pytestmark = [pytest.mark.golden, pytest.mark.seeded]

# `serverNow` = giờ đã dịch theo lần seed hiện tại (`golden_now`)
SEED_TIME_FIELDS = (("period", "period", "openAt"), ("serverNow",))


async def test_registration_board_matches_typescript() -> None:
    golden = load_golden("student", "getRegistrationBoard")
    db = get_database()
    actor = await actor_of(db, "2451010001")
    now = await golden_now(db, golden, golden["output"]["period"]["period"]["openAt"])
    assert now is not None
    board = await get_registration_board(db, actor, now)
    if await same_seed(db, "semesters", golden["output"]["semester"]["id"]):
        assert_matches_golden(golden, board)
    else:
        assert_matches_golden(golden, board, stable=True, ignore=SEED_TIME_FIELDS)


def test_stable_ids_maps_by_first_appearance() -> None:
    a = {"x": ["6af47f3b74181e818b810e53", "6af47f3b74181e818b810e54"], "6af47f3b74181e818b810e54": 1}
    b = {"x": ["111111111111111111111111", "222222222222222222222222"], "222222222222222222222222": 1}
    from tests.golden.compare import stable_ids

    assert stable_ids(a) == stable_ids(b) == {"x": ["<id#0>", "<id#1>"], "<id#1>": 1}
