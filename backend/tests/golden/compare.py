"""So khớp đầu ra Python với GOLDEN MASTER chụp từ service TS (`tests/golden/capture.test.ts`).

Golden được chụp trên 1 trạng thái DB cụ thể (ngay sau `npm run seed`); id ObjectId + vài mốc giờ đổi sau mỗi lần seed.
→ `require_same_seed` kiểm tra id trong golden còn tồn tại trong DB; không còn (đã seed lại) → BỎ QUA test
kèm hướng dẫn, thay vì báo đỏ sai.
Quy trình chuẩn: `npm run seed` → `npm run golden:capture` → `uv run pytest -m golden`
(KHÔNG chạy E2E/test tay xen giữa — chúng thêm thông báo, nhật ký…).

Sửa CÓ CHỦ ĐÍCH sau khi chụp — mọi chỗ khác giữ nguyên bản chụp từ TS:
1. (16/11, Minh duyệt) seed hết trùng giờ giảng viên → 4 lớp đổi GV (GE1002-01 gv001 → gv002, IS2001-02 → gv005,
   IT4999-01 → gv010, MA1003-01 → gv012). Áp bằng script lên ĐÚNG 4 tệp (`admin/listClassSections`,
   `student/getRegistrationBoard`: tên/id GV; `lecturer/getLecturerTimetable`, `lecturer/listLecturerSections` của
   gv001: bỏ GE1002-01).
2. (29/11, Gđ 14 — T14.01) học kỳ hiện tại của seed có học phí minh họa → thêm ĐÚNG 2 khóa
   `tuitionPerCredit: 1000000`, `tuitionDueAt: "2027-03-15T16:59:59.000Z"` vào đối tượng học kỳ 2026-2027-HK2 của 3 tệp
   (`admin/listSemesters`, `admin/listSemesters-q`: hàng `isCurrent`; `student/getRegistrationBoard`: `semester`).
   Học kỳ khác không có khóa nào.
"""

import json
import re
from datetime import datetime
from pathlib import Path
from typing import Any, cast

import pytest
from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase

from app.core.db import Doc
from app.schemas.auth import CurrentUser

GOLDEN_DIR = Path(__file__).resolve().parent


def load_golden(group: str, name: str) -> dict[str, Any]:
    return json.loads((GOLDEN_DIR / group / f"{name}.json").read_text(encoding="utf-8"))


def normalize(value: Any) -> Any:
    """Chuẩn hóa để so sánh: số thực làm tròn 6 chữ số (7 và 7.0 như nhau), bỏ thứ tự khóa (dict so sánh sẵn)."""
    if isinstance(value, bool) or value is None or isinstance(value, str):
        return value
    if isinstance(value, int | float):
        return round(float(value), 6)
    if isinstance(value, list):
        return [normalize(v) for v in value]
    if isinstance(value, dict):
        return {k: normalize(v) for k, v in value.items()}
    return value


async def require_same_seed(db: AsyncDatabase[Doc], collection: str, golden_id: str) -> None:
    if not await same_seed(db, collection, golden_id):
        pytest.skip(
            "Golden master chụp trên lần seed khác (id không còn trong DB) — chạy `npm run seed` rồi "
            "`npm run golden:capture` trước khi so (với hàm đã chuyển sang Python: golden giữ nguyên bản chụp gốc)."
        )


async def same_seed(db: AsyncDatabase[Doc], collection: str, golden_id: str) -> bool:
    return await db[collection].find_one({"_id": ObjectId(golden_id)}, {"_id": 1}) is not None


_OID = re.compile(r"^[0-9a-f]{24}$")
_OID_ANY = re.compile(r"(?<![0-9a-f])[0-9a-f]{24}(?![0-9a-f])")


def stable_ids(value: Any) -> Any:
    """Thay mỗi ObjectId (24 hex, kể cả nằm TRONG chuỗi như khóa "<id>-0") bằng nhãn `<id#n>` theo THỨ TỰ XUẤT HIỆN —
    so được golden với DB đã seed lại (seed tất định: cùng dữ liệu, chỉ khác id). Khóa dict là id (vd.
    `prerequisiteScores`) được duyệt SAU các khóa thường → id đã có nhãn từ phần dữ liệu đứng trước."""
    table: dict[str, str] = {}

    def label(s: str) -> str:
        return table.setdefault(s, f"<id#{len(table)}>")

    def walk(v: Any) -> Any:
        if isinstance(v, str):
            return _OID_ANY.sub(lambda m: label(m.group(0)), v)
        if isinstance(v, list):
            return [walk(x) for x in cast(list[Any], v)]
        if isinstance(v, dict):
            d = cast(dict[str, Any], v)
            keys = sorted(d, key=lambda k: (bool(_OID.match(k)), k))
            return {(label(k) if _OID.match(k) else k): walk(d[k]) for k in keys}
        return v

    return walk(value)


def drop_path(value: Any, path: tuple[str, ...]) -> Any:
    """Bỏ 1 trường theo đường dẫn (giá trị phụ thuộc THỜI ĐIỂM seed, vd. đợt mở = lúc seed − 24 giờ).
    `"*"` = mọi phần tử của danh sách, vd. `("periods", "*", "openAt")`."""
    if not path:
        return value
    head, rest = path[0], path[1:]
    if head == "*" and isinstance(value, list):
        for item in cast(list[Any], value):
            drop_path(item, rest)
    elif isinstance(value, dict):
        d = cast(dict[str, Any], value)
        if not rest:
            d.pop(head, None)
        elif head in d:
            drop_path(d[head], rest)
    return value


async def actor_of(db: AsyncDatabase[Doc], username: str) -> CurrentUser:
    user = await db["user"].find_one({"username": username})
    if user is None:
        pytest.skip(f"Không có tài khoản {username} — chạy `npm run seed`")
    return {"id": str(user["_id"]), "name": user["name"], "username": username, "role": user["role"]}


def diff_paths(expected: Any, actual: Any, path: str = "$", out: list[str] | None = None) -> list[str]:
    """Danh sách đường dẫn khác nhau (để thông báo lỗi dễ đọc khi golden lệch)."""
    out = [] if out is None else out
    if type(expected) is not type(actual):
        out.append(f"{path}: {expected!r} ≠ {actual!r}")
    elif isinstance(expected, dict):
        for k in sorted(set(expected) | set(actual)):
            if k not in actual or k not in expected:
                out.append(f"{path}.{k}: {'thiếu ở Python' if k not in actual else 'thừa ở Python'}")
            else:
                diff_paths(expected[k], actual[k], f"{path}.{k}", out)
    elif isinstance(expected, list):
        if len(expected) != len(actual):
            out.append(f"{path}: độ dài {len(expected)} ≠ {len(actual)}")
        for i, (e, a) in enumerate(zip(expected, actual, strict=False)):
            diff_paths(e, a, f"{path}[{i}]", out)
    elif expected != actual:
        out.append(f"{path}: {expected!r} ≠ {actual!r}")
    return out


_PROBE_COLLECTIONS = (
    "semesters", "classsections", "courses", "registrationperiods", "students", "lecturers", "user", "majors",
    "faculties", "curriculums", "news", "notifications", "auditlogs", "enrollments", "grades",
)  # fmt: skip


async def golden_from_this_seed(db: AsyncDatabase[Doc], golden: dict[str, Any]) -> bool:
    """Golden có chụp trên CHÍNH lần seed đang có trong DB không? (id đầu tiên trong golden còn tồn tại.)
    Golden không chứa id nào → coi như cùng seed (so chính xác)."""
    found = _OID_ANY.findall(json.dumps(golden["output"]))
    if not found:
        return True
    oid = ObjectId(found[0])
    for name in _PROBE_COLLECTIONS:
        if await db[name].find_one({"_id": oid}, {"_id": 1}) is not None:
            return True
    return False


async def assert_golden(
    db: AsyncDatabase[Doc], golden: dict[str, Any], actual: Any, ignore: tuple[tuple[str, ...], ...] = ()
) -> None:
    """So CHÍNH XÁC nếu golden thuộc lần seed hiện tại; chỉ khi chứng minh được golden thuộc lần seed khác mới so theo
    id chuẩn hóa + bỏ các trường phụ thuộc thời điểm seed (`ignore`). → Trả nhầm id vẫn bị bắt khi cùng seed."""
    if await golden_from_this_seed(db, golden):
        assert_matches_golden(golden, actual)
    else:
        assert_matches_golden(golden, actual, stable=True, ignore=ignore)


def assert_matches_golden(
    golden: dict[str, Any], actual: Any, *, stable: bool = False, ignore: tuple[tuple[str, ...], ...] = ()
) -> None:
    """`stable=True`: so theo id chuẩn hóa + bỏ các trường `ignore` (dùng khi DB đã seed lại sau lúc chụp golden)."""
    expected = json.loads(json.dumps(golden["output"]))
    # KHÔNG `default=str`: ObjectId/datetime thô lọt ra (FastAPI lỗi 500 khi trả JSON) phải làm test đỏ (review T6.04)
    got = json.loads(json.dumps(actual))
    for path in ignore:
        drop_path(expected, path)
        drop_path(got, path)
    if stable:
        expected, got = stable_ids(expected), stable_ids(got)
    expected, got = normalize(expected), normalize(got)
    diffs = diff_paths(expected, got)
    assert not diffs, f"{golden['fn']} lệch golden ({len(diffs)} chỗ):\n  " + "\n  ".join(diffs[:20])


async def golden_now(db: AsyncDatabase[Doc], golden: dict[str, Any], period_open_at: str | None) -> datetime | None:
    """Giờ "hiện tại" để chạy lại hàm của golden.

    Đợt đăng ký của seed mở lúc "seed − 24 giờ" (tương đối), còn giờ của golden là hằng số lúc chụp → seed lại vào
    NGÀY KHÁC thì `now` cố định có thể rơi TRƯỚC giờ mở đợt mới ("sắp mở" thay vì "đang mở" — lỗi giả của bộ so, không
    phải của code; gặp ở T6.05 khi seed lại 1 ngày sau lúc chụp). Golden thuộc lần seed khác → dịch `now` để GIỮ NGUYÊN
    khoảng cách `now − openAt` như lúc chụp (đóng đợt/hạn hủy là ngày cố định, xa → không đổi kết quả).
    Cùng lần seed → giữ nguyên giờ của golden (so chính xác)."""
    if not golden.get("now"):
        return None
    fixed = datetime.fromisoformat(golden["now"].replace("Z", "+00:00"))
    if period_open_at is None or await golden_from_this_seed(db, golden):
        return fixed
    current = await db["registrationperiods"].find_one({}, {"openAt": 1}, sort=[("openAt", -1)])
    if current is None:
        return fixed
    return current["openAt"] + (fixed - datetime.fromisoformat(period_open_at.replace("Z", "+00:00")))


async def remap_args(db: AsyncDatabase[Doc], golden: dict[str, Any]) -> list[Any]:
    """Golden thuộc lần seed KHÁC → đổi id trong THAM SỐ sang id tương ứng của lần seed hiện tại (seed tất định):
    - id lớp học phần → tìm theo mã lớp trong chính đầu ra golden (`output.section.code`);
    - `semesterId` → học kỳ hiện tại (golden được chụp với học kỳ hiện tại).
    Cùng lần seed → giữ nguyên."""
    args = json.loads(json.dumps(golden["args"]))
    if await golden_from_this_seed(db, golden):
        return args
    out = golden.get("output") or {}
    section_code = out.get("section", {}).get("code") if isinstance(out, dict) else None
    current = await db["semesters"].find_one({"isCurrent": True}, {"_id": 1})
    for i, a in enumerate(args):
        if isinstance(a, str) and _OID.match(a) and section_code:
            sec = await db["classsections"].find_one({"code": section_code}, {"_id": 1})
            args[i] = str(sec["_id"]) if sec else a
        if isinstance(a, dict) and isinstance(a.get("semesterId"), str) and current:
            a["semesterId"] = str(current["_id"])
    return args
