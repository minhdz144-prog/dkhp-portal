"""TẢI DỮ LIỆU CỦA TÔI (T11.02) — `POST /me/export`.

Kiểm theo GIÁ TRỊ thật (sentinel): tệp của SV A không chứa bất cứ chuỗi nào của SV B; hợp đồng khóa ALLOWLIST từng khối;
không `_id`/băm/token/IP/địa chỉ nội bộ/tên người khác; hội thoại hết hạn không xuất; 3 lần/ngày đếm nguyên tử.
"""

import asyncio
import json
import re
from collections.abc import AsyncIterator, Callable
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from bson import ObjectId
from httpx import AsyncClient
from pymongo import AsyncMongoClient, monitoring
from pymongo.asynchronous.database import AsyncDatabase

from app.api.deps import get_now
from app.core.config import settings
from app.core.db import Doc
from app.main import app
from app.services import export_service
from app.services.auth_service import _create_session  # pyright: ignore[reportPrivateUsage]
from tests.assistant.conftest import Scene, build_scene
from tests.support.auth import Api, login_as
from tests.support.world import World, world

__all__ = ["world"]

DAY = timedelta(days=1)

# Hợp đồng ĐỘC LẬP với code: khối → khóa được phép (khóa lạ ở bất kỳ tầng nào → đỏ)
ALLOWED: dict[str, set[str]] = {
    "": {
        "meta",
        "profile",
        "currentTimetable",
        "enrollments",
        "waitlist",
        "preferences",
        "allocationResults",
        "grades",
        "notifications",
        "assistant",
        "tuition",
    },
    "meta": {"site", "note", "generatedAt", "truncated"},
    # Gđ 14: lệnh thanh toán (mã `HP…` — không phải id nội bộ) + lần hoàn tay
    "tuition": {"payments", "refunds"},
    "tuition.payments": {"txnRef", "semester", "amount", "status", "createdAt", "paidAt"},
    "tuition.refunds": {"amount", "at", "note"},
    "profile": {
        "fullName",
        "username",
        "role",
        "studentCode",
        "major",
        "cohort",
        "className",
        "status",
        "dateOfBirth",
        "email",
    },
    "currentTimetable": {"semester", "totalCredits", "classes", "sessions"},
    "currentTimetable.semester": {"code", "name", "startDate", "endDate"},
    "currentTimetable.classes": {"classCode", "courseCode", "courseName", "credits"},
    "currentTimetable.sessions": {
        "courseCode",
        "courseName",
        "place",
        "dayOfWeek",
        "startPeriod",
        "endPeriod",
        "weeks",
    },
    "enrollments": {"semester", "courseCode", "courseName", "credits", "classCode", "registeredAt"},
    "enrollments.semester": {"code", "name"},
    "waitlist": {"semester", "courseCode", "courseName", "classCode", "joinedAt"},
    "waitlist.semester": {"code", "name"},
    # Gđ 12 — nguyện vọng + TỆP BIÊN NHẬN (đúng dạng tệp SV tải ở trình duyệt) + kết quả lần chạy ĐÃ ghi xong
    "preferences": {"period", "submittedAt", "courses", "prefs", "receiptFile"},
    "preferences.period": {"name", "openAt", "closeAt"},
    "preferences.courses": {"courseCode", "courseName", "acceptedClasses"},
    "preferences.prefs": {"avoidEarly", "avoidEvening", "compactDays", "freeDay", "minimizeGaps"},
    "preferences.receiptFile": {
        "version",
        "periodId",
        "periodName",
        "commitmentSeen",
        "nonce",
        "wishCanonical",
        "receipt",
        "savedAt",
    },
    "allocationResults": {"period", "position", "total", "tier", "received", "notReceived"},
    "allocationResults.period": {"name"},
    "allocationResults.received": {"courseCode", "classCode", "outcome"},
    "allocationResults.notReceived": {"courseCode", "reason"},
    "grades": {"summary", "semesters"},
    "grades.summary": {"gpa10", "gpa4", "creditsEarned", "rank", "failedPending"},
    "grades.semesters": {"code", "name", "term", "cumulative", "courses"},
    "grades.semesters.term": {"gpa10", "gpa4", "credits"},
    "grades.semesters.cumulative": {"gpa10", "gpa4", "credits"},
    "grades.semesters.courses": {
        "courseCode",
        "courseName",
        "credits",
        "attendance",
        "midterm",
        "final",
        "finalScore",
        "letter",
        "passed",
        "locked",
    },
    "notifications": {"type", "title", "body", "read", "createdAt"},
    "assistant": {"consent", "conversations"},
    "assistant.consent": {"version", "ageConfirmed", "grantedAt"},
    "assistant.conversations": {"title", "createdAt", "updatedAt", "expiresAt", "messages"},
    "assistant.conversations.messages": {"role", "text", "at", "status", "rating"},
    "assistant.conversations.messages.rating": {"value", "reason"},
}


def check_keys(value: Any, path: str = "") -> None:
    """Mọi KHÓA ⊆ allowlist của khối (danh sách → kiểm từng phần tử, cùng đường dẫn)."""
    if isinstance(value, list):
        for item in value:
            check_keys(item, path)
    elif isinstance(value, dict):
        assert path in ALLOWED, f"khối lạ: {path or '(gốc)'}"
        extra = set(value) - ALLOWED[path]
        assert not extra, f"{path or '(gốc)'}: khóa ngoài allowlist {extra}"
        for k, v in value.items():
            check_keys(v, f"{path}.{k}" if path else k)


def strings(value: Any) -> list[str]:
    """Mọi chuỗi trong tệp — TRỪ `receiptFile` (Gđ 12): đó là dữ liệu KIỂM CHỨNG công khai của chính SV (biên nhận,
    nonce, mã cam kết, nguyện vọng chuẩn hóa chứa id học phần/lớp/đợt — không phải bí mật) để tự kiểm bốc thăm khi
    mất tệp biên nhận. Khóa của khối này vẫn bị kiểm chặt bằng allowlist (`check_keys`)."""
    if isinstance(value, str):
        return [value]
    if isinstance(value, list):
        return [s for v in value for s in strings(v)]
    if isinstance(value, dict):
        return [s for k, v in value.items() if k != "receiptFile" for s in strings(v)]
    return []


FORBIDDEN = [
    (re.compile(r"^[0-9a-f]{24}$"), "ObjectId"),
    (re.compile(r"[0-9a-f]{24}"), "ObjectId nằm trong chuỗi"),
    (re.compile(r"[0-9a-f]{32}:[0-9a-f]{128}"), "băm mật khẩu"),
    (re.compile(r"^[0-9a-f]{64}$"), "băm token phiên"),
    (re.compile(r"\b\d{1,3}(?:\.\d{1,3}){3}\b"), "địa chỉ IP"),
    (re.compile(r"\.local\b"), "địa chỉ nội bộ"),
]


async def add_private(s: Scene, tag: str, *, conversations: int = 2) -> None:
    """Hàng chờ + thông báo + hội thoại + đồng ý mang dấu riêng `tag` của SV."""
    db, uid, now = s.world.db, ObjectId(s.actor["id"]), s.world.now
    await db["waitlistentries"].insert_one(
        {
            "studentId": s.student["_id"],
            "userId": uid,
            "classSectionId": s.advanced_section["_id"],
            "semesterId": s.world.semester_id,
            "courseId": s.locked["_id"],
            "createdAt": now,
        }
    )
    await db["notifications"].insert_one(
        {
            "userId": uid,
            "type": "enrollment.registered",
            "title": f"Thông báo {tag}",
            "body": f"Nội dung {tag}",
            "href": "/sinh-vien/thoi-khoa-bieu",
            "readAt": None,
            "createdAt": now,
        }
    )
    await db["assistant_consents"].update_one(
        {"_id": uid}, {"$set": {"version": f"v-{tag}", "ageConfirmed": True, "grantedAt": now}}, upsert=True
    )
    await db["assistant_conversations"].insert_many(
        [
            {
                "userId": uid,
                "title": f"Cuộc {tag} {i}",
                "createdAt": now,
                "updatedAt": now + timedelta(minutes=i),
                "expiresAt": now + 180 * DAY,
                "clientIds": [f"cid-{tag}-{i}"],
                "messages": [
                    {"id": f"m-{i}a", "role": "user", "text": f"Câu hỏi {tag} {i}", "at": now, "clientId": f"c-{i}"},
                    {
                        "id": f"m-{i}b",
                        "role": "assistant",
                        "text": f"Trả lời {tag} {i}",
                        "at": now,
                        "status": "done",
                        "startedAt": now,
                        "cards": [{"type": "x", "secretId": str(ObjectId())}],
                        "sources": [],
                        "grounded": True,
                        "rating": {"value": "up", "reason": None, "at": now},
                    },
                ],
            }
            for i in range(conversations)
        ]
    )


async def api_of(client: AsyncClient, s: Scene) -> Api:
    token, _ = await _create_session(s.world.db, ObjectId(s.actor["id"]), datetime.now(UTC))
    return Api(client, token, s.actor)


@pytest.fixture
async def pair(world: World, client: AsyncClient) -> AsyncIterator[tuple[Scene, Scene, Api, Api]]:
    a, b = await build_scene(world), await build_scene(world)
    await add_private(a, "DAU-CUA-A")
    await add_private(b, "DAU-CUA-B")
    yield a, b, await api_of(client, a), await api_of(client, b)


async def export(api: Api) -> dict[str, Any]:
    res = await api.raw("POST", "/me/export", {})
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["ok"], body
    return body["data"]


async def test_file_contains_only_my_data(pair: tuple[Scene, Scene, Api, Api]) -> None:
    a, b, api_a, _ = pair
    data = await export(api_a)
    text = json.dumps(data, ensure_ascii=False)
    # của mình: có đủ
    for mine in (a.student["fullName"], a.student["studentCode"], a.enrolled_section["code"], "DAU-CUA-A"):
        assert mine in text
    # của người khác: không một dấu vết
    for theirs in (*b.secrets, b.student["className"], b.enrolled_section["code"], b.base["code"], "DAU-CUA-B"):
        assert theirs not in text, theirs
    # giảng viên của lớp mình cũng là người khác → không có tên
    assert a.lecturer["fullName"] not in text


async def test_key_contract_and_no_secrets(pair: tuple[Scene, Scene, Api, Api]) -> None:
    a, _, api_a, _ = pair
    data = await export(api_a)
    check_keys(data)
    assert set(data) == ALLOWED[""], "thiếu khối"
    for s in strings(data):
        for pattern, what in FORBIDDEN:
            assert not pattern.search(s), f"{what}: {s!r}"
    assert a.user["email"] not in json.dumps(data, ensure_ascii=False)


async def test_counts_match_source(pair: tuple[Scene, Scene, Api, Api]) -> None:
    a, _, api_a, _ = pair
    db = a.world.db
    data = await export(api_a)
    assert len(data["enrollments"]) == await db["enrollments"].count_documents({"studentId": a.student["_id"]}) == 1
    assert len(data["waitlist"]) == await db["waitlistentries"].count_documents({"studentId": a.student["_id"]}) == 1
    uid = ObjectId(a.actor["id"])
    assert len(data["notifications"]) == await db["notifications"].count_documents({"userId": uid})
    courses = [c for sem in data["grades"]["semesters"] for c in sem["courses"]]
    assert len(courses) == await db["grades"].count_documents({"studentId": a.student["_id"]}) == 2
    assert {c["courseCode"] for c in courses} == {a.base["code"], a.failed["code"]}
    enr = data["enrollments"][0]
    assert enr["classCode"] == a.enrolled_section["code"] and enr["courseCode"] == a.advanced["code"]
    assert data["currentTimetable"]["classes"][0]["classCode"] == a.enrolled_section["code"]
    assert len(data["assistant"]["conversations"]) == 2
    assert data["assistant"]["conversations"][0]["title"] == "Cuộc DAU-CUA-A 1"  # mới nhất lên đầu
    assert data["assistant"]["consent"]["version"] == "v-DAU-CUA-A"
    assert data["meta"]["truncated"] is False


async def test_own_birth_date_and_school_email_are_included(pair: tuple[Scene, Scene, Api, Api]) -> None:
    a, b, api_a, _ = pair
    for s, email, dob in ((a, "a.zz@truong.example", "2006-03-05"), (b, "b.zz@truong.example", "2005-12-31")):
        await s.world.db["user"].update_one({"_id": s.user["_id"]}, {"$set": {"email": email, "dateOfBirth": dob}})
    data = await export(api_a)
    assert data["profile"]["email"] == "a.zz@truong.example" and data["profile"]["dateOfBirth"] == "2006-03-05"
    text = json.dumps(data, ensure_ascii=False)
    assert "b.zz@" not in text and "2005-12-31" not in text


async def test_dates_are_vietnam_time(pair: tuple[Scene, Scene, Api, Api]) -> None:
    data = await export(pair[2])
    iso_vn = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+07:00$")
    for value in (
        data["meta"]["generatedAt"],
        data["enrollments"][0]["registeredAt"],
        data["waitlist"][0]["joinedAt"],
        data["notifications"][0]["createdAt"],
        data["currentTimetable"]["semester"]["startDate"],
        data["assistant"]["consent"]["grantedAt"],
        data["assistant"]["conversations"][0]["messages"][0]["at"],
    ):
        assert iso_vn.match(value), value


async def test_fresh_student_has_empty_blocks(client: AsyncClient, world: World) -> None:
    sv = await world.student()
    await world.db["user"].insert_one(
        {"_id": sv.user_id, "name": sv.actor["name"], "username": sv.actor["username"].lower(), "role": "student"}
        | {"email": f"{sv.actor['username'].lower()}@test.lotrinh.local"}
    )
    token, _ = await _create_session(world.db, sv.user_id, datetime.now(UTC))
    data = await export(Api(client, token, sv.actor))
    check_keys(data)
    assert data["enrollments"] == [] and data["waitlist"] == [] and data["notifications"] == []
    assert data["grades"] == {"summary": None, "semesters": []}
    assert data["assistant"] == {"consent": None, "conversations": []}
    assert data["currentTimetable"]["classes"] == []


async def test_expired_conversations_are_not_exported(
    pair: tuple[Scene, Scene, Api, Api], clock: Callable[[datetime], None]
) -> None:
    """Hết hạn theo giờ của APP (TTL monitor của MongoDB chạy theo giờ thật nên bản ghi vẫn còn) → không xuất."""
    a, _, api_a, _ = pair
    db, uid = a.world.db, ObjectId(a.actor["id"])
    soon = datetime.now(UTC) + timedelta(hours=2)
    await db["assistant_conversations"].update_one(
        {"userId": uid, "title": "Cuộc DAU-CUA-A 0"}, {"$set": {"expiresAt": soon}}
    )
    clock(soon + timedelta(minutes=1))
    data = await export(api_a)
    assert await db["assistant_conversations"].count_documents({"userId": uid}) == 2, "bản ghi phải còn trong DB"
    assert [c["title"] for c in data["assistant"]["conversations"]] == ["Cuộc DAU-CUA-A 1"]


async def test_limits_are_reported_as_truncated(world: World, client: AsyncClient) -> None:
    s = await build_scene(world)
    await add_private(s, "CAT", conversations=21)
    data = await export(await api_of(client, s))
    assert len(data["assistant"]["conversations"]) == 20
    assert data["meta"]["truncated"] is True


async def test_more_than_100_notifications_is_truncated(world: World, client: AsyncClient) -> None:
    s = await build_scene(world)
    uid = ObjectId(s.actor["id"])
    await world.db["notifications"].insert_many(
        [
            {
                "userId": uid,
                "type": "grade.published",
                "title": f"TB {i}",
                "body": "",
                "href": None,
                "readAt": None,
                "createdAt": world.now,
            }
            for i in range(101)
        ]
    )
    data = await export(await api_of(client, s))
    assert len(data["notifications"]) == 100
    assert data["meta"]["truncated"] is True


async def test_only_students(client: AsyncClient, db_test: AsyncDatabase[Doc]) -> None:
    assert (await client.post("/me/export", json={})).status_code == 401
    for role in ("lecturer", "admin"):
        api = await login_as(client, db_test, role)
        res = await api.raw("POST", "/me/export", {})
        assert res.status_code == 403, role
        assert res.json()["code"] == "FORBIDDEN"


async def test_three_per_day_then_429_and_audit_has_no_content(
    pair: tuple[Scene, Scene, Api, Api], clock: Callable[[datetime], None]
) -> None:
    a, _, api_a, api_b = pair
    db = a.world.db
    for _ in range(3):
        await export(api_a)
    res = await api_a.raw("POST", "/me/export", {})
    assert res.status_code == 429
    assert res.json()["code"] == "EXPORT_LIMIT"
    await export(api_b)  # người khác không bị ảnh hưởng
    logs = await db["auditlogs"].find({"action": "account.export", "actorId": ObjectId(a.actor["id"])}).to_list()
    assert len(logs) == 3, "mỗi lần tải thành công đúng 1 dòng nhật ký, lần bị từ chối không ghi"
    assert {log["actorRole"] for log in logs} == {"student"}
    assert all(log["metadata"] == {} for log in logs), "nhật ký không chứa nội dung tệp"
    # sang ngày mới (giờ VN) → lại được
    clock(datetime.now(UTC) + DAY)
    await export(api_a)


async def test_parallel_requests_never_exceed_three(world: World, client: AsyncClient) -> None:
    """Bộ đếm nguyên tử (không đếm-rồi-ghi): 10 yêu cầu cùng lúc → ĐÚNG 3 thành công."""
    s = await build_scene(world)
    api = await api_of(client, s)
    codes = [r.status_code for r in await asyncio.gather(*(api.raw("POST", "/me/export", {}) for _ in range(10)))]
    assert sorted(codes) == [200] * 3 + [429] * 7


class Counter(monitoring.CommandListener):
    def __init__(self) -> None:
        self.names: list[str] = []

    def started(self, event: monitoring.CommandStartedEvent) -> None:
        self.names.append(event.command_name)

    def succeeded(self, event: monitoring.CommandSucceededEvent) -> None:
        pass

    def failed(self, event: monitoring.CommandFailedEvent) -> None:
        pass


async def add_preference(s: Scene, applied: bool) -> tuple[ObjectId, ObjectId]:
    """1 nguyện vọng + (tùy chọn) kết quả của 1 lần chạy cho SV của `s` — dựng thẳng DB (luồng thật kiểm ở
    tests/admin)."""
    db, now = s.world.db, s.world.now
    period_id = (
        await db["preferenceperiods"].insert_one(
            {
                "semesterId": s.world.semester_id,
                "name": "Đợt NV xuất dữ liệu",
                "openAt": now,
                "closeAt": now,
                "lotteryCommitment": "c" * 64,
            }
        )
    ).inserted_id
    course = s.base
    await db["coursepreferences"].insert_one(
        {
            "periodId": period_id,
            "semesterId": s.world.semester_id,
            "studentId": s.student["_id"],
            "userId": ObjectId(s.actor["id"]),
            "courses": [{"courseId": course["_id"], "sectionIds": [s.enrolled_section["_id"]]}],
            "prefs": {
                "avoidEarly": False,
                "avoidEvening": True,
                "compactDays": False,
                "freeDay": None,
                "minimizeGaps": False,
            },
            "nonce": "a" * 32,
            "receipt": "b" * 64,
            "commitmentSeen": "c" * 64,
            "updatedAt": now,
        }
    )
    run_id = (
        await db["allocationruns"].insert_one(
            {
                "periodId": period_id,
                "status": "applied" if applied else "applying",
                "receipts": ["b" * 64],
                "sections": [{"id": str(s.enrolled_section["_id"]), "code": s.enrolled_section["code"]}],
            }
        )
    ).inserted_id
    await db["allocationresults"].insert_one(
        {
            "runId": run_id,
            "periodId": period_id,
            "studentId": s.student["_id"],
            "position": 1,
            "tier": 2023,
            "input": {"courses": [{"courseId": str(course["_id"]), "sectionIds": [str(s.enrolled_section["_id"])]}]},
            "picks": [{"courseId": str(course["_id"]), "sectionId": str(s.enrolled_section["_id"])}],
            "unassigned": [],
            "apply": {
                "status": "applied",
                "sections": [{"sectionId": str(s.enrolled_section["_id"]), "outcome": "done"}],
            },
            "createdAt": now,
        }
    )
    return period_id, run_id


async def test_preferences_and_only_finished_results_are_exported(world: World, client: AsyncClient) -> None:
    """H7: nguyện vọng (kèm tệp biên nhận) có trong tệp; kết quả CHỈ khi lần chạy đã ghi xong; không lẫn dữ liệu
    người khác."""
    a, b = await build_scene(world), await build_scene(world)
    await add_preference(a, applied=False)
    _, run_b = await add_preference(b, applied=True)
    data_a = await export(await api_of(client, a))
    check_keys(data_a)
    assert len(data_a["preferences"]) == 1 and data_a["allocationResults"] == []  # lần chạy của a chưa xong
    rf = data_a["preferences"][0]["receiptFile"]
    assert rf["receipt"] == "b" * 64 and rf["nonce"] == "a" * 32 and rf["version"] == "NTT-NV/1"
    assert data_a["preferences"][0]["courses"][0]["acceptedClasses"] == [a.enrolled_section["code"]]
    data_b = await export(await api_of(client, b))
    assert data_b["allocationResults"][0]["received"][0]["classCode"] == b.enrolled_section["code"]
    assert data_b["allocationResults"][0]["received"][0]["outcome"] == "done"
    text_a = json.dumps(data_a, ensure_ascii=False)
    assert b.enrolled_section["code"] not in text_a and str(run_b) not in text_a


async def test_building_the_file_only_reads_and_stays_within_budget(world: World) -> None:
    """Phần DỰNG tệp chỉ đọc (đếm lượt + nhật ký nằm ngoài) — số lệnh đo được ghi trong ghi chú báo cáo."""
    s = await build_scene(world)
    await add_private(s, "DO-LENH")
    await add_preference(s, applied=True)
    rec = Counter()
    mongo: AsyncMongoClient[Any] = AsyncMongoClient(settings.mongodb_uri, tz_aware=True, event_listeners=[rec])
    try:
        await export_service.build_export(mongo[world.db.name], s.actor, world.now)
    finally:
        await mongo.close()
    reads = [n for n in rec.names if n in ("find", "aggregate", "count", "getMore")]
    assert not [n for n in rec.names if n in ("insert", "update", "delete", "findAndModify")]
    # đo 22/11: 22 lệnh (SV có đủ mọi khối); Gđ 12 +3 (nguyện vọng, mã lớp chấp nhận, kết quả phân bổ); Gđ 14 +2 (lệnh
    # thanh toán, lần hoàn)
    assert len(reads) <= 27, (len(reads), reads)


@pytest.fixture
def clock() -> Any:
    """Ghi đè giờ của API trong 1 test."""

    def set_now(value: datetime) -> None:
        app.dependency_overrides[get_now] = lambda: value

    yield set_now
    app.dependency_overrides.pop(get_now, None)
