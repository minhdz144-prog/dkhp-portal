from datetime import UTC, datetime, timedelta, timezone

from app.core.result import err, ok
from app.schemas.common import iso_js, to_object_id


def test_iso_js_matches_javascript_to_iso_string() -> None:
    assert iso_js(datetime(2026, 11, 11, 3, 0, 0, tzinfo=UTC)) == "2026-11-11T03:00:00.000Z"


def test_iso_js_truncates_microseconds_to_milliseconds() -> None:
    # JS Date chỉ có mili giây; Mongo cũng chỉ lưu mili giây
    assert iso_js(datetime(2026, 1, 2, 3, 4, 5, 678999, tzinfo=UTC)) == "2026-01-02T03:04:05.678Z"


def test_iso_js_converts_other_timezones_to_utc() -> None:
    vn = timezone(timedelta(hours=7))
    assert iso_js(datetime(2026, 11, 11, 7, 0, 0, tzinfo=vn)) == "2026-11-11T00:00:00.000Z"


def test_iso_js_treats_naive_as_utc() -> None:
    assert iso_js(datetime(2026, 11, 11, 3, 0, 0)) == "2026-11-11T03:00:00.000Z"


def test_envelope_helpers() -> None:
    assert ok({"a": 1}) == {"ok": True, "data": {"a": 1}}
    assert err("Lỗi", "CODE") == {"ok": False, "error": "Lỗi", "code": "CODE"}


def test_to_object_id() -> None:
    assert to_object_id("abc") is None
    assert to_object_id("") is None
    oid = to_object_id("65a1b2c3d4e5f6a7b8c9d0e1")
    assert oid is not None and str(oid) == "65a1b2c3d4e5f6a7b8c9d0e1"
