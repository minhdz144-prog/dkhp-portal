"""Hạn mức nhiều tầng của Trợ lý AI (red team #3, #4, #5) — chạy trên DB kiểm thử thật (đếm nguyên tử ở MongoDB)."""

from datetime import UTC, datetime, timedelta
from typing import Any

import anyio
from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase

from app.assistant import quota
from app.assistant.quota import Fail, Ok
from app.core.config import Settings, settings
from app.core.db import Doc

# 21/11/2030 10:00 giờ VN (03:00 UTC) — ở TƯƠNG LAI: TTL monitor của MongoDB (~60 s/lần) không xóa mất bản ghi
# khóa/đếm giữa test (ngày cố định trong quá khứ từng làm test chập chờn). Tháng 11 Los Angeles theo PST (UTC−8) →
# Google đặt lại 08:00 UTC = 15:00 VN
NOW = datetime(2030, 11, 21, 3, 0, tzinfo=UTC)


def cfg(**kw: Any) -> Settings:
    base = {"ai_user_per_minute": 1000, "ai_user_per_day": 1000, "ai_global_calls_per_day": 1000}
    return settings.model_copy(update={"ai_provider": "fake", "ai_global_calls_per_minute": 1000, **base, **kw})


async def take(db: AsyncDatabase[Doc], uid: ObjectId, now: datetime, s: Settings) -> Ok | Fail:
    """acquire rồi nhả ngay (mô phỏng 1 câu hỏi xong)."""
    res = await quota.acquire(db, uid, now, s)
    if isinstance(res, Ok):
        await quota.release(db, uid, res.token)
    return res


async def test_disabled_provider_writes_nothing(adb: AsyncDatabase[Doc]) -> None:
    res = await quota.acquire(adb, ObjectId(), NOW, cfg(ai_provider="off"))
    assert res == Fail("AI_DISABLED")
    assert await adb["assistant_usage"].count_documents({}) == 0


async def test_db_switch_off_disables(adb: AsyncDatabase[Doc]) -> None:
    await quota.set_switch(adb, False)
    assert await quota.acquire(adb, ObjectId(), NOW, cfg()) == Fail("AI_DISABLED")
    await quota.set_switch(adb, True)
    assert isinstance(await quota.acquire(adb, ObjectId(), NOW, cfg()), Ok)


async def test_lock_busy_while_running(adb: AsyncDatabase[Doc]) -> None:
    uid = ObjectId()
    first = await quota.acquire(adb, uid, NOW, cfg())
    assert isinstance(first, Ok)
    assert await quota.acquire(adb, uid, NOW + timedelta(seconds=5), cfg()) == Fail("AI_BUSY")
    await quota.release(adb, uid, first.token)
    assert isinstance(await quota.acquire(adb, uid, NOW + timedelta(seconds=6), cfg()), Ok)


async def test_ten_parallel_acquires_one_wins(adb: AsyncDatabase[Doc]) -> None:
    uid = ObjectId()
    results: list[Ok | Fail] = []

    async def one() -> None:
        results.append(await quota.acquire(adb, uid, NOW, cfg()))

    async with anyio.create_task_group() as tg:
        for _ in range(10):
            tg.start_soon(one)
    assert sum(isinstance(r, Ok) for r in results) == 1
    assert results.count(Fail("AI_BUSY")) == 9


async def test_expired_lock_is_taken_immediately_without_ttl_monitor(adb: AsyncDatabase[Doc]) -> None:
    uid = ObjectId()
    first = await quota.acquire(adb, uid, NOW, cfg())
    assert isinstance(first, Ok)
    # Lượt trước "chết" giữa chừng, TTL monitor của MongoDB chưa kịp xóa (~60 s/lần) → vẫn lấy được ngay khi quá hạn
    later = NOW + timedelta(seconds=settings.ai_lock_ttl_s + 1)
    second = await quota.acquire(adb, uid, later, cfg())
    assert isinstance(second, Ok) and second.token != first.token


async def test_release_with_stale_token_keeps_new_lock(adb: AsyncDatabase[Doc]) -> None:
    uid = ObjectId()
    old = await quota.acquire(adb, uid, NOW, cfg())
    assert isinstance(old, Ok)
    new = await quota.acquire(adb, uid, NOW + timedelta(seconds=settings.ai_lock_ttl_s + 1), cfg())
    assert isinstance(new, Ok)
    assert await quota.release(adb, uid, old.token) is False  # lượt cũ dọn dẹp muộn
    assert await quota.acquire(adb, uid, NOW + timedelta(seconds=settings.ai_lock_ttl_s + 2), cfg()) == Fail("AI_BUSY")
    assert await quota.release(adb, uid, new.token) is True


async def test_per_minute_limit_with_retry_after(adb: AsyncDatabase[Doc]) -> None:
    uid, s = ObjectId(), cfg(ai_user_per_minute=2)
    assert isinstance(await take(adb, uid, NOW, s), Ok)
    assert isinstance(await take(adb, uid, NOW + timedelta(seconds=10), s), Ok)
    res = await take(adb, uid, NOW + timedelta(seconds=20), s)
    assert isinstance(res, Fail) and res.code == "AI_RATE_LIMITED"
    assert res.retry_after == 40  # lượt cũ nhất (NOW) ra khỏi cửa sổ 60 s sau 40 s nữa
    # bị từ chối → khóa đã nhả, ngày SV không bị trừ
    assert await quota.used_today(adb, uid, NOW) == 2
    assert isinstance(await take(adb, uid, NOW + timedelta(seconds=61), s), Ok)


async def test_per_day_limit_does_not_overcount(adb: AsyncDatabase[Doc]) -> None:
    uid, s = ObjectId(), cfg(ai_user_per_day=2)
    for i in range(2):
        assert isinstance(await take(adb, uid, NOW + timedelta(minutes=i), s), Ok)
    # mở lại lúc 0:00 giờ VN (NOW = 10:00 VN → còn 14 giờ − 5 phút)
    assert await take(adb, uid, NOW + timedelta(minutes=5), s) == Fail("AI_USER_DAILY_LIMIT", 14 * 3600 - 300)
    assert await quota.used_today(adb, uid, NOW) == 2
    # khóa đã nhả sau khi bị từ chối
    assert await adb["assistant_usage"].count_documents({"kind": "lock"}) == 0


async def test_day_rolls_over_at_midnight_vietnam(adb: AsyncDatabase[Doc]) -> None:
    uid, s = ObjectId(), cfg(ai_user_per_day=1)
    before_midnight = datetime(2030, 11, 21, 16, 59, tzinfo=UTC)  # 23:59 VN
    assert isinstance(await take(adb, uid, before_midnight, s), Ok)
    assert await take(adb, uid, before_midnight + timedelta(seconds=30), s) == Fail("AI_USER_DAILY_LIMIT", 30)
    assert isinstance(await take(adb, uid, before_midnight + timedelta(minutes=2), s), Ok)  # 00:01 VN hôm sau


async def test_global_exhausted_refuses_without_charging_student(adb: AsyncDatabase[Doc]) -> None:
    s = cfg(ai_global_calls_per_day=2)
    assert await quota.charge_model_call(adb, NOW, s) is None
    assert await quota.charge_model_call(adb, NOW, s) is None
    res = await quota.charge_model_call(adb, NOW, s)
    assert isinstance(res, Fail) and res.code == "AI_GLOBAL_DAILY_LIMIT"
    uid = ObjectId()
    acq = await quota.acquire(adb, uid, NOW, s)
    assert isinstance(acq, Fail) and acq.code == "AI_GLOBAL_DAILY_LIMIT"
    assert acq.retry_after == 5 * 3600  # mở lại 15:00 giờ VN
    assert await quota.used_today(adb, uid, NOW) == 0
    assert await adb["assistant_usage"].count_documents({"kind": "lock"}) == 0


async def test_twenty_parallel_charges_respect_cap_without_false_exhaustion(adb: AsyncDatabase[Doc]) -> None:
    s = cfg(ai_global_calls_per_day=5)
    results: list[Fail | None] = []

    async def one() -> None:
        results.append(await quota.charge_model_call(adb, NOW, s))

    async with anyio.create_task_group() as tg:
        for _ in range(20):
            tg.start_soon(one)
    # Lần đầu tạo bộ đếm đua nhau (upsert trùng _id → E11000) KHÔNG được bị hiểu là "hết lượt"
    assert results.count(None) == 5
    assert all(isinstance(r, Fail) and r.code == "AI_GLOBAL_DAILY_LIMIT" for r in results if r is not None)


async def test_global_per_minute_limit(adb: AsyncDatabase[Doc]) -> None:
    s = cfg(ai_global_calls_per_minute=2)
    assert await quota.charge_model_call(adb, NOW, s) is None
    assert await quota.charge_model_call(adb, NOW + timedelta(seconds=20), s) is None
    res = await quota.charge_model_call(adb, NOW + timedelta(seconds=30), s)
    assert isinstance(res, Fail) and res.code == "AI_RATE_LIMITED" and res.retry_after == 30
    assert await quota.charge_model_call(adb, NOW + timedelta(seconds=61), s) is None  # phút mới


async def test_global_day_resets_at_15h_vietnam(adb: AsyncDatabase[Doc]) -> None:
    s = cfg(ai_global_calls_per_day=1)
    before = datetime(2030, 11, 21, 7, 59, tzinfo=UTC)  # 14:59 VN = 23:59 PST
    assert await quota.charge_model_call(adb, before, s) is None
    assert isinstance(await quota.charge_model_call(adb, before + timedelta(seconds=30), s), Fail)
    assert await quota.charge_model_call(adb, before + timedelta(minutes=2), s) is None  # 15:01 VN


async def test_mark_exhausted_blocks_until_google_reset(adb: AsyncDatabase[Doc]) -> None:
    await quota.mark_exhausted(adb, NOW)
    res = await quota.acquire(adb, ObjectId(), NOW + timedelta(hours=1), cfg())
    assert isinstance(res, Fail) and res.code == "AI_GLOBAL_DAILY_LIMIT" and res.retry_after == 4 * 3600
    assert isinstance(await quota.charge_model_call(adb, NOW, cfg()), Fail)
    reset = datetime(2030, 11, 21, 8, 0, 1, tzinfo=UTC)  # 15:00:01 VN
    assert isinstance(await quota.acquire(adb, ObjectId(), reset, cfg()), Ok)


async def test_refund_user_day(adb: AsyncDatabase[Doc]) -> None:
    uid = ObjectId()
    assert isinstance(await take(adb, uid, NOW, cfg()), Ok)
    assert await quota.used_today(adb, uid, NOW) == 1
    await quota.refund_user_day(adb, uid, NOW)
    assert await quota.used_today(adb, uid, NOW) == 0
    await quota.refund_user_day(adb, uid, NOW)  # không âm
    assert await quota.used_today(adb, uid, NOW) == 0


async def test_status_snapshot(adb: AsyncDatabase[Doc]) -> None:
    uid, s = ObjectId(), cfg(ai_user_per_day=30)
    assert isinstance(await take(adb, uid, NOW, s), Ok)
    st = await quota.read_status(adb, uid, NOW, s)
    assert st == {"enabled": True, "usedToday": 1, "perDay": 30, "globalExhausted": False}
    await quota.mark_exhausted(adb, NOW)
    assert (await quota.read_status(adb, uid, NOW, s))["globalExhausted"] is True
    assert (await quota.read_status(adb, uid, NOW, cfg(ai_provider="off")))["enabled"] is False


async def test_usage_documents_expire(adb: AsyncDatabase[Doc]) -> None:
    uid = ObjectId()
    assert isinstance(await take(adb, uid, NOW, cfg()), Ok)
    assert await quota.charge_model_call(adb, NOW, cfg()) is None
    docs = await adb["assistant_usage"].find({}).to_list()
    assert docs and all(d["expiresAt"] > NOW for d in docs)
    # bộ đếm theo ngày tự xóa sau ≤ 2 ngày (câu chữ ở /quyen-rieng-tu)
    assert all(d["expiresAt"] <= NOW + timedelta(days=2) for d in docs)


def test_seed_wipe_keeps_global_usage_counter() -> None:
    from app.seed.__main__ import WIPE

    assert "assistant_usage" not in WIPE  # Google không đặt lại khi mình seed giữa ngày
    assert {"assistant_conversations", "assistant_consents"} <= set(WIPE)


class _RacingCollection:
    """Collection giả: lần tạo bộ đếm gặp E11000 (lượt khác vừa tạo) — các lệnh khác chạy thật trên DB kiểm thử."""

    def __init__(self, real: Any) -> None:
        self.real = real

    async def update_one(self, *_a: Any, **_k: Any) -> None:
        from pymongo.errors import DuplicateKeyError

        raise DuplicateKeyError("E11000 duplicate key error")

    def __getattr__(self, name: str) -> Any:
        return getattr(self.real, name)


async def test_counter_creation_race_is_not_exhaustion(adb: AsyncDatabase[Doc]) -> None:
    # MongoDB tự thử lại upsert chỉ-có-_id nên cuộc đua hiếm khi lộ ra (20 lượt song song không tái hiện được) →
    # mô phỏng thẳng kết quả của cuộc đua: bộ đếm đã có (count 0), upsert của mình nhận E11000
    col = adb["assistant_usage"]
    await col.insert_one({"_id": "gday:dua", "count": 0, "kind": "global_day"})
    assert await quota._bump(_RacingCollection(col), "gday:dua", 5, {}) is True  # type: ignore[arg-type]
    assert (await col.find_one({"_id": "gday:dua"}) or {})["count"] == 1
