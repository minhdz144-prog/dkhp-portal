"""ĐỢT NGUYỆN VỌNG — quản trị (Gđ 12): vòng đời (H9), thế giới đóng khi TẠO (C8), bí mật không nằm trong DB (C9),
API (422)."""

import json

from bson import ObjectId
from httpx import AsyncClient
from pymongo.asynchronous.database import AsyncDatabase

from app.allocation.lottery import commitment, derive_secret
from app.core.config import settings
from app.core.db import Doc
from app.domain.datetime_vn import to_datetime_input_vn
from app.schemas.preference import PreferencePeriodInput
from app.services import preference_period_service as periods
from tests.support.auth import login_as
from tests.support.preference import PrefWorld, pw

__all__ = ["pw"]


def data(w: PrefWorld, **over: object) -> PreferencePeriodInput:
    base: dict[str, object] = {
        "semesterId": str(w.semester_id),
        "name": "Đợt nguyện vọng thử",
        "openAt": to_datetime_input_vn(w.at(-60)),
        "closeAt": to_datetime_input_vn(w.at(60)),
        "targetCohorts": [2025],
        "targetMajorIds": [],
        "priority": "cohort",
        "maxCourses": 8,
    }
    return PreferencePeriodInput(**(base | over))  # type: ignore[arg-type]


async def test_create_publishes_commitment_and_never_stores_secret(pw: PrefWorld) -> None:
    pid = await pw.period(name="Đợt có mã cam kết")
    doc = await pw.db["preferenceperiods"].find_one({"_id": ObjectId(pid)})
    assert doc is not None
    secret = derive_secret(settings.lottery_key.get_secret_value(), pid)
    assert doc["lotteryCommitment"] == commitment(secret)  # công bố NGAY lúc tạo
    assert doc["runId"] is None and doc["createdBy"] == "admin"
    # C9: không collection nào chứa giá trị bí mật (người chỉ ĐỌC được DB không biết)
    for name in await pw.db.list_collection_names():
        async for d in pw.db[name].find({}):
            assert secret not in json.dumps(d, default=str), name
    assert await pw.db["auditlogs"].find_one({"action": "admin.create", "targetId": ObjectId(pid)})


async def test_only_current_semester_and_key_required(pw: PrefWorld, monkeypatch: object) -> None:
    other = (await pw.db["semesters"].insert_one({"code": "ZZN-OLD", "name": "Cũ", "isCurrent": False})).inserted_id
    res = await periods.save_period(pw.db, None, data(pw, semesterId=str(other)), pw.admin, pw.at(-90))
    assert res["code"] == "NOT_CURRENT_SEMESTER"
    from pydantic import SecretStr

    monkeypatch.setattr(settings, "lottery_key", SecretStr(""))  # type: ignore[attr-defined]
    res = await periods.save_period(pw.db, None, data(pw), pw.admin, pw.at(-90))
    assert res["code"] == "LOTTERY_KEY_MISSING"


async def test_overlap_with_direct_period_of_same_audience_is_rejected(pw: PrefWorld) -> None:
    """C8 — thế giới đóng: đợt TRỰC TIẾP cùng học kỳ, trùng đối tượng, cửa sổ giao nhau → từ chối."""
    direct = await pw.direct_period(start=30, end=200, cohorts=[2025])
    res = await periods.save_period(pw.db, None, data(pw), pw.admin, pw.at(-90))
    assert res["code"] == "FCFS_OVERLAP" and "trực tiếp" in res["error"]
    # khác đối tượng (khóa khác) → được
    assert (await periods.save_period(pw.db, None, data(pw, targetCohorts=[2026]), pw.admin, pw.at(-90)))["ok"]
    # đợt trực tiếp "mọi khóa" (danh sách rỗng) trùng với MỌI đối tượng
    await pw.db["registrationperiods"].update_one({"_id": direct}, {"$set": {"targetCohorts": []}})
    res = await periods.save_period(pw.db, None, data(pw, targetCohorts=[2026]), pw.admin, pw.at(-90))
    assert res["code"] == "FCFS_OVERLAP"
    await pw.db["registrationperiods"].delete_one({"_id": direct})


async def test_lifecycle_edit_delete_rules(pw: PrefWorld) -> None:
    """H9: sửa sau khi đóng → PERIOD_CLOSED; xóa đang mở → IN_USE; đã đóng có nguyện vọng → HAS_WISHES."""
    pid = await pw.period()
    assert (await periods.save_period(pw.db, pid, data(pw, name="Đổi tên khi đang mở"), pw.admin, pw.at(0)))["ok"]
    closed = await periods.save_period(pw.db, pid, data(pw), pw.admin, pw.at(61))
    assert closed["code"] == "PERIOD_CLOSED"
    assert (await periods.delete_period(pw.db, pid, pw.admin, pw.at(0)))["code"] == "IN_USE"
    await pw.db["coursepreferences"].insert_one(
        {"periodId": ObjectId(pid), "studentId": ObjectId(), "updatedAt": pw.at(0)}
    )
    assert (await periods.delete_period(pw.db, pid, pw.admin, pw.at(61)))["code"] == "HAS_WISHES"
    empty = await pw.period()
    assert (await periods.delete_period(pw.db, empty, pw.admin, pw.at(61)))["ok"]
    assert await pw.db["preferenceperiods"].find_one({"_id": ObjectId(empty)}) is None


async def test_api_rejects_unknown_fields_and_bad_ranges(
    client: AsyncClient, db_test: AsyncDatabase[Doc], pw: PrefWorld
) -> None:
    admin = await login_as(client, db_test, "admin")
    body = json.loads(data(pw).model_dump_json())
    assert (await admin.raw("POST", "/admin/preference-periods", body | {"secret": "x"})).status_code == 422
    assert (await admin.raw("POST", "/admin/preference-periods", body | {"maxCourses": 11})).status_code == 422
    flipped = body | {"openAt": body["closeAt"], "closeAt": body["openAt"]}
    assert (await admin.raw("POST", "/admin/preference-periods", flipped)).status_code == 422
    listed = await admin.call("GET", "/admin/preference-periods")
    assert listed["ok"] is True and isinstance(listed["data"], list)
    # chưa có lần chạy → không bí mật, không khóa trong mọi phản hồi GET (C9)
    assert "secret" not in json.dumps(listed) and '"seed"' not in json.dumps(listed)
