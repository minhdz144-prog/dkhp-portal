"""Bộ dựng dữ liệu cho kiểm thử HỦY LỚP HỌC PHẦN (Gđ 13) — DB `dkhp_pytest`.

Gọi SERVICE trực tiếp với giờ TRUYỀN VÀO (`w.at(phút)`) → điều khiển được mọi mốc mà không phải ngủ chờ:
- đợt đăng ký [t0 − 120′, t0 − 60′) — ĐÃ ĐÓNG 1 giờ → `w.at(0)` hủy được (cần đóng ≥ 5′);
- học kỳ bắt đầu sau 60 ngày (chỉ hủy được TRƯỚC ngày bắt đầu);
- đăng ký / vào hàng chờ chạy lúc đợt còn mở (`w.at(-90)`), bằng CHÍNH lõi đăng ký (`register_class`, `join_waitlist`).
Mỗi test 1 học kỳ RIÊNG (fixture phạm vi hàm) → test thêm/sửa đợt không ảnh hưởng test khác. Mã học phần ZZH…,
SV khóa 2024.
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
from app.schemas.admin import ClassCancelInput
from app.schemas.auth import CurrentUser
from app.services import class_cancel_service as cc
from app.services.enrollment_service import join_waitlist, register_class
from tests.support.world import Student

MIN = timedelta(minutes=1)
WEEKS = list(range(1, 16))
_seq = itertools.count(1)


@dataclass
class CancelWorld:
    db: AsyncDatabase[Doc]
    t0: datetime
    semester_id: ObjectId
    period_id: ObjectId
    admin: CurrentUser
    major_id: ObjectId = field(default_factory=ObjectId)
    _sections_of: dict[str, int] = field(default_factory=dict)

    def at(self, minutes: float) -> datetime:
        return self.t0 + minutes * MIN

    async def semester(self) -> Doc:
        doc = await self.db["semesters"].find_one({"_id": self.semester_id})
        assert doc is not None
        return doc

    async def course(self, credits: int = 3) -> Doc:
        n = next(_seq)
        doc: Doc = {
            "code": f"ZZH{n:04d}",
            "name": f"Học phần hủy lớp {n}",
            "credits": credits,
            "prerequisites": [],
            "isActive": True,
        }
        doc["_id"] = (await self.db["courses"].insert_one(doc)).inserted_id
        return doc

    async def lecturer(self) -> Doc:
        n = next(_seq)
        doc: Doc = {
            "lecturerCode": f"zzh{n:04d}",
            "fullName": f"Giảng Viên ZZH{n}",
            "academicTitle": "ThS.",
            "userId": ObjectId(),
            "facultyId": None,
        }
        doc["_id"] = (await self.db["lecturers"].insert_one(doc)).inserted_id
        return doc

    async def section(
        self,
        course: Doc,
        day: int = 2,
        start: int = 1,
        end: int = 3,
        *,
        capacity: int = 40,
        min_to_open: int = 0,
        lecturer: Doc | None = None,
    ) -> Doc:
        n = self._sections_of[course["code"]] = self._sections_of.get(course["code"], 0) + 1
        doc: Doc = {
            "semesterId": self.semester_id,
            "courseId": course["_id"],
            "code": f"{course['code']}-{n:02d}",
            "capacity": capacity,
            "enrolledCount": 0,
            "minToOpen": min_to_open,
            "status": "open",
            "lecturerId": lecturer["_id"] if lecturer else None,
            "schedule": [{"dayOfWeek": day, "startPeriod": start, "endPeriod": end, "weeks": WEEKS, "room": ""}],
            "updatedAt": self.at(-600),
        }
        doc["_id"] = (await self.db["classsections"].insert_one(doc)).inserted_id
        return doc

    async def students(self, count: int, cohort: int = 2024) -> list[Student]:
        docs: list[Doc] = []
        for _ in range(count):
            n = next(_seq)
            docs.append(
                {
                    "_id": ObjectId(),
                    "userId": ObjectId(),
                    "studentCode": f"{cohort % 100:02d}5188{n:04d}",
                    "fullName": f"Sinh Viên ZZH{n}",
                    "majorId": self.major_id,
                    "cohort": cohort,
                    "status": "dang-hoc",
                    "enrollmentRevision": 0,
                }
            )
        await self.db["students"].insert_many(docs)
        return [
            Student(
                actor={"id": str(d["userId"]), "name": d["fullName"], "username": d["studentCode"], "role": "student"},
                student_id=d["_id"],
                user_id=d["userId"],
            )
            for d in docs
        ]

    async def register(self, sv: Student, sec: Doc, at: float = -90) -> None:
        res = await register_class(self.db, sv.actor, str(sec["_id"]), self.at(at))
        assert res["ok"] is True, res

    async def wait(self, sv: Student, sec: Doc, at: float = -90) -> None:
        res = await join_waitlist(self.db, sv.actor, str(sec["_id"]), self.at(at))
        assert res["ok"] is True, res

    async def doc(self, sec: Doc) -> Doc:
        fresh = await self.db["classsections"].find_one({"_id": sec["_id"]})
        assert fresh is not None
        return fresh

    async def cancel(
        self,
        sec: Doc,
        reason: str = "room_unavailable",
        note: str = "",
        *,
        confirm: str | None = None,
        expected: int | None = None,
        at: float = 0,
    ) -> dict[str, Any]:
        fresh = await self.doc(sec)
        data = ClassCancelInput(
            reason=reason,  # type: ignore[arg-type]
            note=note,
            confirmCode=fresh["code"] if confirm is None else confirm,
            expectedEnrolled=fresh["enrolledCount"] if expected is None else expected,
        )
        return await cc.cancel_class_section(self.db, str(sec["_id"]), data, self.admin, self.at(at))

    async def sweep(self, sec: Doc, at: float = 0, budget: float = cc.CANCEL_BUDGET_S) -> dict[str, Any]:
        res = await cc.continue_cancel(self.db, str(sec["_id"]), self.admin, self.at(at), budget_s=budget)
        assert res["ok"] is True, res
        return res["data"]

    async def sweep_all(self, sec: Doc, at: float = 0, budget: float = cc.CANCEL_BUDGET_S) -> dict[str, Any]:
        for _ in range(30):
            data = await self.sweep(sec, at, budget)
            if data["done"]:
                return data
        raise AssertionError("dọn chưa xong sau 30 lượt")

    async def period(
        self,
        start: float,
        end: float,
        *,
        cancel_deadline: float | None = None,
        name: str | None = None,
        cohorts: list[int] | None = None,
    ) -> ObjectId:
        doc = {
            "semesterId": self.semester_id,
            "name": name or f"Đợt kiểm thử hủy lớp {next(_seq)}",
            "openAt": self.at(start),
            "closeAt": self.at(end),
            "cancelDeadline": self.at(cancel_deadline) if cancel_deadline is not None else None,
            "targetCohorts": cohorts if cohorts is not None else [2024],
            "targetMajorIds": [],
        }
        return (await self.db["registrationperiods"].insert_one(doc)).inserted_id

    async def notices(self, user_id: ObjectId, type_: str = "class.cancelled") -> list[Doc]:
        return await self.db["notifications"].find({"userId": user_id, "type": type_}).to_list()

    async def audits(self, action: str, sec: Doc) -> list[Doc]:
        return await self.db["auditlogs"].find({"action": action, "targetId": sec["_id"]}).to_list()


async def invariant_ok(db: AsyncDatabase[Doc], semester_id: ObjectId) -> list[str]:
    """count(Enrollment) ≤ enrolledCount ≤ capacity ở MỌI lớp của học kỳ — trả danh sách lớp vi phạm."""
    bad: list[str] = []
    async for s in db["classsections"].find({"semesterId": semester_id}):
        n = await db["enrollments"].count_documents({"classSectionId": s["_id"]})
        if not n <= s["enrolledCount"] <= s["capacity"]:
            bad.append(f"{s['code']}: {n} ≤ {s['enrolledCount']} ≤ {s['capacity']}")
    return bad


@pytest.fixture
async def cw(db_test: AsyncDatabase[Doc]) -> AsyncIterator[CancelWorld]:
    t0 = datetime.now(UTC).replace(second=0, microsecond=0)
    await db_test["semesters"].update_many({"isCurrent": True}, {"$set": {"isCurrent": False}})
    sem = {
        "code": f"ZZH-TEST-{next(_seq)}",
        "name": "Học kỳ kiểm thử hủy lớp",
        "academicYear": "2026-2027",
        "term": 2,
        "startDate": t0 + timedelta(days=60),
        "endDate": t0 + timedelta(days=180),
        "minCredits": 0,
        "maxCredits": 30,
        "isCurrent": True,
    }
    sem_id = (await db_test["semesters"].insert_one(sem)).inserted_id
    period = {
        "semesterId": sem_id,
        "name": "Đợt 1 kiểm thử hủy lớp",
        "openAt": t0 - 120 * MIN,
        "closeAt": t0 - 60 * MIN,
        "cancelDeadline": t0 - 60 * MIN,
        "targetCohorts": [2024],
        "targetMajorIds": [],
    }
    period_id = (await db_test["registrationperiods"].insert_one(period)).inserted_id
    admin: CurrentUser = {"id": str(ObjectId()), "name": "PĐT kiểm thử", "username": "zzh-pdt", "role": "admin"}
    yield CancelWorld(db=db_test, t0=t0, semester_id=sem_id, period_id=period_id, admin=admin)
    await db_test["semesters"].update_one({"_id": sem_id}, {"$set": {"isCurrent": False}})
