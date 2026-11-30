"""Bộ dựng dữ liệu cho kiểm thử ĐỢT NGUYỆN VỌNG (Gđ 12) — DB `dkhp_pytest`.

Gọi SERVICE trực tiếp với giờ TRUYỀN VÀO (`w.at(phút)`) → điều khiển được mọi mốc (mở, đóng, chốt + 2 phút, vòng số công
cộng, khóa quá 5 phút) mà không phải ngủ chờ. Học kỳ RIÊNG đặt làm học kỳ hiện tại, KHÔNG có đợt trực tiếp nào (thế
giới đóng); test cần đợt trực tiếp thì tự tạo (`direct_period`). Mã học phần ZZN…, SV khóa 2025 mặc định.
"""

import itertools
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase

from app.core.db import Doc
from app.domain.datetime_vn import to_datetime_input_vn
from app.schemas.auth import CurrentUser
from app.schemas.preference import PreferenceInput, PreferencePeriodInput
from app.services import allocation_service as alloc
from app.services import preference_period_service as periods
from app.services import preference_service as prefs_svc

MIN = timedelta(minutes=1)
WEEKS = list(range(1, 16))
OFF = {"avoidEarly": False, "avoidEvening": False, "compactDays": False, "freeDay": None, "minimizeGaps": False}
_seq = itertools.count(1)


@dataclass
class Sv:
    actor: CurrentUser
    student_id: ObjectId
    user_id: ObjectId
    code: str


@dataclass
class PrefWorld:
    db: AsyncDatabase[Doc]
    t0: datetime  # mốc gốc (đã làm tròn phút) — đợt mở t0 − 60', đóng t0 + 60'
    semester_id: ObjectId
    admin: CurrentUser
    major_id: ObjectId = field(default_factory=ObjectId)
    _sections_of: dict[str, int] = field(default_factory=dict)

    def at(self, minutes: float) -> datetime:
        return self.t0 + minutes * MIN

    async def course(self, credits: int = 3, prerequisites: list[Doc] | None = None) -> Doc:
        n = next(_seq)
        doc: Doc = {
            "code": f"ZZN{n:04d}",
            "name": f"Học phần nguyện vọng {n}",
            "credits": credits,
            "prerequisites": prerequisites or [],
            "isActive": True,
        }
        doc["_id"] = (await self.db["courses"].insert_one(doc)).inserted_id
        return doc

    async def section(self, course: Doc, day: int, start: int, end: int, capacity: int = 40) -> Doc:
        n = self._sections_of[course["code"]] = self._sections_of.get(course["code"], 0) + 1
        doc: Doc = {
            "semesterId": self.semester_id,
            "courseId": course["_id"],
            "code": f"{course['code']}-{n:02d}",
            "capacity": capacity,
            "enrolledCount": 0,
            "minToOpen": 0,
            "status": "open",
            "lecturerId": None,
            "schedule": [{"dayOfWeek": day, "startPeriod": start, "endPeriod": end, "weeks": WEEKS, "room": ""}],
            "updatedAt": self.at(-600),
        }
        doc["_id"] = (await self.db["classsections"].insert_one(doc)).inserted_id
        return doc

    async def students(self, count: int, cohort: int = 2025) -> list[Sv]:
        docs: list[Doc] = []
        for _ in range(count):
            n = next(_seq)
            docs.append(
                {
                    "_id": ObjectId(),
                    "userId": ObjectId(),
                    "studentCode": f"{cohort % 100:02d}5199{n:04d}",
                    "fullName": f"Sinh Viên ZZN{n}",
                    "majorId": self.major_id,
                    "cohort": cohort,
                    "status": "dang-hoc",
                    "enrollmentRevision": 0,
                }
            )
        await self.db["students"].insert_many(docs)
        return [
            Sv(
                actor={"id": str(d["userId"]), "name": d["fullName"], "username": d["studentCode"], "role": "student"},
                student_id=d["_id"],
                user_id=d["userId"],
                code=d["studentCode"],
            )
            for d in docs
        ]

    async def student(self, cohort: int = 2025) -> Sv:
        return (await self.students(1, cohort))[0]

    async def period(self, **over: Any) -> str:
        data = {
            "semesterId": str(self.semester_id),
            "name": f"Đợt nguyện vọng kiểm thử {next(_seq)}",
            "openAt": to_datetime_input_vn(self.at(-60)),
            "closeAt": to_datetime_input_vn(self.at(60)),
            "targetCohorts": [2025],
            "targetMajorIds": [],
            "priority": "cohort",
            "maxCourses": 10,
        } | over
        res = await periods.save_period(self.db, None, PreferencePeriodInput(**data), self.admin, self.at(-90))
        assert res["ok"] is True, res
        return res["data"]["id"]

    async def wish(
        self,
        sv: Sv,
        period_id: str,
        courses: list[tuple[Doc, list[Doc]]],
        prefs: dict[str, Any] | None = None,
        at: float = 0,
    ) -> dict[str, Any]:
        body = PreferenceInput(
            courses=[{"courseId": str(c["_id"]), "sectionIds": [str(s["_id"]) for s in secs]} for c, secs in courses],  # type: ignore[arg-type]
            prefs=prefs or OFF,  # type: ignore[arg-type]
        )
        return await prefs_svc.save_preference(self.db, sv.actor, period_id, body, self.at(at))

    async def freeze(self, period_id: str, at: float = 63) -> str:
        res = await alloc.freeze(self.db, period_id, self.admin, self.at(at))
        assert res["ok"] is True, res
        return res["data"]["runId"]

    async def compute(self, run_id: str, at: float = 64) -> dict[str, Any]:
        res = await alloc.compute(self.db, run_id, self.admin, self.at(at))
        assert res["ok"] is True, res
        return res["data"]

    async def apply_all(self, run_id: str, at: float = 65) -> dict[str, Any]:
        for _ in range(50):
            res = await alloc.apply_chunk(self.db, run_id, self.admin, self.at(at))
            assert res["ok"] is True, res
            if res["data"]["done"]:
                return res["data"]
        raise AssertionError("ghi chưa xong sau 50 lô")

    async def count(self, section: Doc) -> int:
        doc = await self.db["classsections"].find_one({"_id": section["_id"]}, {"enrolledCount": 1})
        return doc["enrolledCount"] if doc else -1

    async def enrolled(self, section: Doc) -> int:
        return await self.db["enrollments"].count_documents({"classSectionId": section["_id"]})

    async def direct_period(self, start: float, end: float, cohorts: list[int] | None = None) -> ObjectId:
        doc = {
            "semesterId": self.semester_id,
            "name": f"Đợt trực tiếp kiểm thử {next(_seq)}",
            "openAt": self.at(start),
            "closeAt": self.at(end),
            "cancelDeadline": self.at(end),
            "targetCohorts": cohorts if cohorts is not None else [2025],
            "targetMajorIds": [],
        }
        return (await self.db["registrationperiods"].insert_one(doc)).inserted_id


async def invariant_ok(db: AsyncDatabase[Doc], semester_id: ObjectId) -> list[str]:
    """count(Enrollment) ≤ enrolledCount ≤ capacity ở MỌI lớp của học kỳ — trả danh sách lớp vi phạm."""
    bad: list[str] = []
    async for s in db["classsections"].find({"semesterId": semester_id}):
        n = await db["enrollments"].count_documents({"classSectionId": s["_id"]})
        if not n <= s["enrolledCount"] <= s["capacity"]:
            bad.append(f"{s['code']}: {n} ≤ {s['enrolledCount']} ≤ {s['capacity']}")
    return bad


@pytest.fixture(scope="module")
async def pw(db_test: AsyncDatabase[Doc]) -> AsyncIterator[PrefWorld]:
    t0 = datetime.now(UTC).replace(second=0, microsecond=0)
    await db_test["semesters"].update_many({"isCurrent": True}, {"$set": {"isCurrent": False}})
    sem = {
        "code": f"ZZN-TEST-{next(_seq)}",
        "name": "Học kỳ kiểm thử nguyện vọng",
        "academicYear": "2026-2027",
        "term": 2,
        "startDate": t0 - timedelta(days=30),
        "endDate": t0 + timedelta(days=120),
        "minCredits": 2,
        "maxCredits": 12,
        "isCurrent": True,
    }
    sem_id = (await db_test["semesters"].insert_one(sem)).inserted_id
    admin_id = ObjectId()
    admin: CurrentUser = {"id": str(admin_id), "name": "PĐT kiểm thử", "username": "zzn-admin", "role": "admin"}
    yield PrefWorld(db=db_test, t0=t0, semester_id=sem_id, admin=admin)
    await db_test["semesters"].update_one({"_id": sem_id}, {"$set": {"isCurrent": False}})
