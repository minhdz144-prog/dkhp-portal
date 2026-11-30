"""DẤU VÂN TAY DỮ LIỆU SEED (T6.06) — chứng minh seed Python tạo ĐÚNG dữ liệu như seed TS cũ.

Mỗi collection → danh sách document CHUẨN HÓA:
- bỏ `_id`, `__v`, `createdAt`, `updatedAt` (khác nhau mỗi lần seed);
- mọi ObjectId (kể cả dạng chuỗi 24 hex, vd. `account.accountId`) → MÃ NGHIỆP VỤ của đối tượng được trỏ tới
  ("courses:SE3005", "students:2451010001"…) → so được giữa 2 lần seed dù id khác;
- bỏ trường phụ thuộc thời điểm/ngẫu nhiên thật: `account.password` (muối ngẫu nhiên — kiểm riêng bằng đăng nhập),
  `registrationperiods.openAt` (= lúc seed − 24 giờ);
- ngày giờ → ISO; số nguyên dạng 4.0 → 4 (driver Node lưu int32, Python lưu double nếu không cẩn thận — vẫn tính là
  KHÁC ở `types`, xem `type_signature`);
- sắp document theo JSON → không phụ thuộc thứ tự chèn.
Rồi băm SHA-256. `snapshot()` trả bản đầy đủ để tìm chỗ lệch khi phát triển.

Dùng: `uv run python -m app.seed.digest --write tests/fixtures/seed_digest.json` (sau seed TS — chụp chuẩn),
      `uv run python -m app.seed.digest --check tests/fixtures/seed_digest.json` (sau seed Python),
      `--snapshot <tệp>` ghi bản đầy đủ để so `diff`.
"""

import argparse
import asyncio
import hashlib
import json
import re
import sys
from datetime import datetime
from pathlib import Path
from typing import Any, cast

from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase

from app.core.db import Doc, close_client, get_database
from app.schemas.common import iso_js

# collection → hàm lấy mã nghiệp vụ (để thay ObjectId)
KEYS: dict[str, Any] = {
    "faculties": lambda d: d["slug"],
    "majors": lambda d: d["code"],
    "news": lambda d: d["slug"],
    "courses": lambda d: d["code"],
    "semesters": lambda d: d["code"],
    "user": lambda d: d["username"],
    "lecturers": lambda d: d["lecturerCode"],
    "students": lambda d: d["studentCode"],
    "classsections": lambda d: d["code"],
    "registrationperiods": lambda d: d["name"],
    "curriculums": lambda d: f"{d['majorId']}@{d['cohort']}",
}
# Thứ tự: collection được trỏ tới phải có mã TRƯỚC (curriculums dùng majorId → cần majors)
COLLECTIONS = [
    "faculties",
    "majors",
    "news",
    "courses",
    "curriculums",
    "semesters",
    "user",
    "account",
    "lecturers",
    "students",
    "grades",
    "classsections",
    "enrollments",
    "registrationperiods",
]
# Seed phải để TRỐNG các collection này (xóa sạch dữ liệu phát sinh khi dùng)
EMPTY = [
    "auditlogs", "notifications", "waitlistentries", "auth_sessions", "login_attempts", "loginlocks",
    # Gđ 14 — so trực tiếp ở test_seed (tệp dấu vân tay không đổi: `compare()` chỉ duyệt khóa có trong tệp mẫu)
    "tuitionpayments", "tuitionrefunds", "fake_gateway_txns",
]  # fmt: skip
DROP_TOP = {"_id", "__v", "createdAt", "updatedAt"}
# openAt = lúc seed − 24 giờ; closeAt = max(31/12/2026, lúc seed + 30 ngày) → đổi theo ngày seed (công thức kiểm riêng)
DROP_FIELD = {"account": {"password"}, "registrationperiods": {"openAt", "closeAt", "cancelDeadline"}}
_HEX24 = re.compile(r"^[0-9a-f]{24}$")


def _canon(value: Any, names: dict[str, str]) -> Any:
    if isinstance(value, ObjectId):
        return names.get(str(value), "<id lạ>")
    if isinstance(value, str) and _HEX24.match(value):
        return names.get(value, value)
    if isinstance(value, datetime):
        return iso_js(value)
    if isinstance(value, bool) or value is None:
        return value
    if isinstance(value, float) and value.is_integer():
        return int(value)
    if isinstance(value, list):
        return [_canon(v, names) for v in cast(list[Any], value)]
    if isinstance(value, dict):
        return {k: _canon(v, names) for k, v in sorted(cast(dict[str, Any], value).items())}
    return value


def _types(value: Any) -> Any:
    """Kiểu BSON của từng trường lá (int/float/str…) — bắt trường hợp Python lưu 4.0 (double) thay vì 4 (int32)."""
    if isinstance(value, dict):
        return {k: _types(v) for k, v in sorted(cast(dict[str, Any], value).items()) if k not in DROP_TOP}
    if isinstance(value, list):
        items = cast(list[Any], value)
        return [_types(items[0])] if items else []
    return type(value).__name__


async def snapshot(db: AsyncDatabase[Doc]) -> dict[str, Any]:
    names: dict[str, str] = {}
    raw: dict[str, list[Doc]] = {}
    for name in COLLECTIONS:
        raw[name] = await db[name].find({}).to_list()
        key = KEYS.get(name)
        if key is not None:
            for d in raw[name]:
                k = key({**d, "majorId": names.get(str(d.get("majorId")), d.get("majorId"))})
                names[str(d["_id"])] = f"{name}:{k}"
    out: dict[str, Any] = {}
    for name in COLLECTIONS:
        drop = DROP_TOP | DROP_FIELD.get(name, set())
        docs = [_canon({k: v for k, v in d.items() if k not in drop}, names) for d in raw[name]]
        rows = sorted(json.dumps(d, ensure_ascii=False, sort_keys=True) for d in docs)
        type_rows = sorted({json.dumps(_types(d), sort_keys=True) for d in raw[name]})
        out[name] = {"count": len(rows), "rows": rows, "types": type_rows}
    for name in EMPTY:
        out[name] = {"count": await db[name].count_documents({})}
    return out


def digest(snap: dict[str, Any]) -> dict[str, Any]:
    result: dict[str, Any] = {}
    for name, part in snap.items():
        entry: dict[str, Any] = {"count": part["count"]}
        if "rows" in part:
            entry["sha256"] = hashlib.sha256("\n".join(part["rows"]).encode("utf-8")).hexdigest()
            entry["types"] = hashlib.sha256("\n".join(part["types"]).encode("utf-8")).hexdigest()
        result[name] = entry
    return result


def compare(expected: dict[str, Any], actual: dict[str, Any]) -> list[str]:
    return [
        f"{name}: kỳ vọng {expected[name]} ≠ thực tế {actual.get(name)}"
        for name in expected
        if expected[name] != actual.get(name)
    ]


async def _main(args: argparse.Namespace) -> int:
    sys.stdout.reconfigure(encoding="utf-8")  # type: ignore[union-attr]
    db = get_database()
    try:
        snap = await snapshot(db)
    finally:
        await close_client()
    current = digest(snap)
    if args.snapshot:
        Path(args.snapshot).write_text(json.dumps(snap, ensure_ascii=False, indent=1), encoding="utf-8")  # noqa: ASYNC240
        print(f"Đã ghi bản đầy đủ: {args.snapshot}")
    if args.write:
        Path(args.write).write_text(json.dumps(current, indent=2) + "\n", encoding="utf-8")  # noqa: ASYNC240
        print(f"Đã ghi dấu vân tay: {args.write}")
        return 0
    if args.check:
        expected = json.loads(Path(args.check).read_text(encoding="utf-8"))  # noqa: ASYNC240
        problems = compare(expected, current)
        for p in problems:
            print("  ✘", p)
        print("✔ Dữ liệu seed khớp dấu vân tay." if not problems else f"✘ Lệch {len(problems)} collection.")
        return 1 if problems else 0
    print(json.dumps(current, indent=2))
    return 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Dấu vân tay dữ liệu seed")
    parser.add_argument("--write", help="ghi dấu vân tay ra tệp")
    parser.add_argument("--check", help="so với tệp dấu vân tay")
    parser.add_argument("--snapshot", help="ghi bản đầy đủ (để diff)")
    raise SystemExit(asyncio.run(_main(parser.parse_args())))
