"""Bộ dựng dữ liệu `World` DÙNG CHUNG (lõi đăng ký, quản trị, Trợ lý AI) — chạy trên DB `dkhp_pytest`.

Module thường (không phải conftest): pytest không cho `pytest_plugins` ở conftest con → thư mục test nào cần thì import
`World` + fixture `world` từ đây (tách ra ở T10.02, trước đó nằm trong `tests/enrollment/conftest.py`).

`world`: 1 học kỳ kiểm thử (tín chỉ [6, 9]) + 1 đợt đăng ký đang mở (khóa 2023–2024, hạn hủy sau 1 giờ) quanh giờ THẬT,
đặt làm học kỳ hiện tại (DB kiểm thử không có học kỳ nào khác). Mỗi test tự tạo SV + lớp riêng qua `world.*`
→ các test độc lập, chạy riêng lẻ được.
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
from app.schemas.auth import CurrentUser

HOUR = timedelta(hours=1)
WEEKS = list(range(1, 16))
_seq = itertools.count(1)
_course_seq = itertools.count(1)  # riêng cho mã học phần → mã luôn 4 chữ số (khớp mẫu `[A-Z]{2,4}\d{4}`)


@dataclass
class Student:
    actor: CurrentUser
    student_id: ObjectId
    user_id: ObjectId


@dataclass
class World:
    db: AsyncDatabase[Doc]
    now: datetime
    semester_id: ObjectId
    major_id: ObjectId = field(default_factory=ObjectId)
    # Hậu tố lớp đánh số THEO HỌC PHẦN (-01, -02…) → mã lớp luôn khớp mẫu của Trợ lý AI `XX0000-00` (bộ đếm chung cũ
    # lên 3–4 chữ số khi chạy cả bộ test)
    _sections_of: dict[str, int] = field(default_factory=dict)

    async def course(self, credits: int = 3, prerequisites: list[Doc] | None = None) -> Doc:
        n = next(_course_seq)
        doc: Doc = {
            "code": f"ZZE{n:04d}",
            "name": f"Học phần kiểm thử {n}",
            "credits": credits,
            "prerequisites": prerequisites or [],
            "isActive": True,
        }
        doc["_id"] = (await self.db["courses"].insert_one(doc)).inserted_id
        return doc

    async def section(
        self, course: Doc, day: int, start: int, end: int, capacity: int = 40, weeks: list[int] | None = None
    ) -> Doc:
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
            "schedule": [
                {"dayOfWeek": day, "startPeriod": start, "endPeriod": end, "weeks": weeks or WEEKS, "room": ""}
            ],
        }
        doc["_id"] = (await self.db["classsections"].insert_one(doc)).inserted_id
        return doc

    async def students(self, count: int, cohort: int = 2023) -> list[Student]:
        """Tạo nhiều SV 1 lệnh (insert_many) — 200 SV cho bài tranh chấp không tốn 200 lượt mạng."""
        docs: list[Doc] = []
        for _ in range(count):
            n = next(_seq)
            docs.append(
                {
                    "_id": ObjectId(),
                    "userId": ObjectId(),
                    "studentCode": f"ZZE{n:06d}",
                    "fullName": f"Sinh Viên ZZE{n}",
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

    async def student(self, cohort: int = 2023) -> Student:
        return (await self.students(1, cohort))[0]

    async def count(self, section: Doc) -> int:
        doc = await self.db["classsections"].find_one({"_id": section["_id"]}, {"enrolledCount": 1})
        return doc["enrolledCount"] if doc else -1

    async def enrolled_in(self, sv: Student, section: Doc) -> bool:
        return (
            await self.db["enrollments"].find_one({"studentId": sv.student_id, "classSectionId": section["_id"]})
            is not None
        )

    async def position(self, sv: Student, section: Doc) -> int:
        me = await self.db["waitlistentries"].find_one({"studentId": sv.student_id, "classSectionId": section["_id"]})
        if me is None:
            return 0
        ahead = await self.db["waitlistentries"].count_documents(
            {
                "classSectionId": section["_id"],
                "$or": [
                    {"createdAt": {"$lt": me["createdAt"]}},
                    {"createdAt": me["createdAt"], "_id": {"$lt": me["_id"]}},
                ],
            }
        )
        return ahead + 1


@pytest.fixture(scope="module")
async def world(db_test: AsyncDatabase[Doc]) -> AsyncIterator[World]:
    now = datetime.now(UTC)
    await db_test["semesters"].update_many({"isCurrent": True}, {"$set": {"isCurrent": False}})
    sem: dict[str, Any] = {
        "code": f"ZZE-TEST-{next(_seq)}",
        "name": "Học kỳ kiểm thử",
        "academicYear": "2026-2027",
        "term": 2,
        "startDate": now - 30 * 24 * HOUR,
        "endDate": now + 120 * 24 * HOUR,
        "minCredits": 6,
        "maxCredits": 9,
        "isCurrent": True,
    }
    sem_id = (await db_test["semesters"].insert_one(sem)).inserted_id
    await db_test["registrationperiods"].insert_one(
        {
            "semesterId": sem_id,
            "name": "Đợt kiểm thử",
            "openAt": now - HOUR,
            "closeAt": now + 2 * HOUR,
            "cancelDeadline": now + HOUR,
            "targetCohorts": [2023, 2024],
            "targetMajorIds": [],
        }
    )
    yield World(db=db_test, now=now, semester_id=sem_id)
    await db_test["semesters"].update_one({"_id": sem_id}, {"$set": {"isCurrent": False}})
