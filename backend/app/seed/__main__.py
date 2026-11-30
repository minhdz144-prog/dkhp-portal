"""SEED DỮ LIỆU DEMO — `npm run seed` (bản Python của `scripts/seed.ts`, T6.06). Chạy lại được: XÓA SẠCH rồi tạo lại,
kết quả giống hệt nhau và giống hệt bản TS cũ (bộ sinh ngẫu nhiên có hạt giống, cùng thứ tự gọi — `tests/test_seed.py`).

Dữ liệu công khai của trường (data/ntt/*.json): khoa/viện, ngành, tin tức, CTĐT (mô phỏng).
Dữ liệu GIẢ (tự sinh): tài khoản, sinh viên, giảng viên, điểm, lớp học phần, đăng ký.
Mốc thời gian: học kỳ hiện tại = HK2 năm học 2026–2027 (đang mở đăng ký); các khóa đang học 2023–2026 đã có điểm mọi
học kỳ trước (dữ liệu mô phỏng). Lượt đăng ký sẵn đi qua CHÍNH các luật 2–6 (`evaluate_registration`).
"""

import argparse
import asyncio
import json
import math
import re
import sys
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase

from app.core.config import settings
from app.core.db import Doc, close_client, get_database
from app.core.security import hash_password
from app.domain.constants import NEWS_CATEGORY_SLUGS
from app.domain.grading import compute_final_score, to_letter_grade
from app.domain.js import js_round, js_trim
from app.repositories.indexes import ensure_indexes
from app.rules import build_best_scores, evaluate_registration
from app.seed import DEMO_ACCOUNTS, DEMO_PASSWORD
from app.seed.lecturers import assign_lecturers, lecturer_conflicts
from app.seed.names import vietnamese_name
from app.seed.random import Random
from app.seed.schedule import SESSIONS, SectionRequest, allocate_schedule
from app.services.admin_common import js_num, timestamp
from app.services.auth_service import credential_doc

DATA = Path(__file__).resolve().parents[3] / "data" / "ntt"

# ---------------- cấu hình (giữ NGUYÊN như seed.ts) ----------------
SEED = 20261209  # hạt giống cố định
COHORTS = (2023, 2024, 2025, 2026)
STUDENTS_PER_GROUP = 38  # mỗi (ngành × khóa) → 2 ngành × 4 khóa × 38 = 304 SV
LECTURER_COUNT = 20
CURRENT_YEAR = 2026  # năm học 2026–2027
CURRENT_TERM = 2
ENROLL_RATE = 0.6  # tỉ lệ SV (không phải SV demo) đã đăng ký sẵn
EMAIL_DOMAIN = "demo.lotrinh.local"
NTT_SOURCE_NAME = "Phòng Quản lý Đào tạo – Trường ĐH Nguyễn Tất Thành"
DEMO_STUDENT = next(a["username"] for a in DEMO_ACCOUNTS if a["role"] == "student")
DEMO_LECTURER = next(a["username"] for a in DEMO_ACCOUNTS if a["role"] == "lecturer")
DEMO_ADMIN = next(a["username"] for a in DEMO_ACCOUNTS if a["role"] == "admin")
TITLES = ("ThS.", "ThS.", "ThS.", "TS.", "TS.", "PGS.TS.")
WEIGHTS = {"attendance": 10, "midterm": 30, "final": 60}

# Collection seed sở hữu toàn bộ → xóa sạch. Kèm dữ liệu phát sinh khi dùng (nhật ký, thông báo, hàng chờ, phiên, khóa
# tạm) để không còn bản ghi mồ côi trỏ vào tài khoản/lớp cũ; `session`, `verification`, `rateLimit` = Better Auth cũ.
WIPE = (
    "auditlogs", "enrollments", "waitlistentries", "notifications", "grades", "classsections", "registrationperiods",
    "semesters", "curriculums", "courses", "students", "lecturers", "majors", "faculties", "news", "loginlocks",
    "session", "account", "user", "verification", "rateLimit", "auth_sessions", "login_attempts",
    # Trợ lý AI: hội thoại + đồng ý gắn với tài khoản cũ. KHÔNG xóa `assistant_usage` — bộ đếm lượt gọi toàn hệ thống
    # phải sống qua seed giữa ngày (Google không đặt lại hạn mức khi mình seed); bản ghi cũ tự hết hạn (TTL).
    "assistant_conversations", "assistant_consents",
    # Mã đặt lại mật khẩu + mail giả gắn với tài khoản cũ. KHÔNG xóa `usage_counters` (seed không làm mới hạn mức).
    "password_resets", "mail_outbox",
    # Gđ 12: đợt nguyện vọng + nguyện vọng + lần chạy + kết quả (seed KHÔNG tạo — kịch bản demo/E2E tạo bằng testkit)
    "preferenceperiods", "coursepreferences", "allocationruns", "allocationresults",
    # Gđ 14: lệnh thanh toán, lần hoàn tay, "sổ VNPay giả" của cổng giả lập (seed KHÔNG tạo giao dịch nào)
    "tuitionpayments", "tuitionrefunds", "fake_gateway_txns",
)  # fmt: skip


def _json(name: str) -> Any:
    return json.loads((DATA / name).read_text(encoding="utf-8"))


PROGRAMS: list[dict[str, Any]] = [
    {"code": "7480103", "short": "01", "classTag": "DPM", "curriculum": _json("curriculum-7480103.json")},
    {"code": "7480201", "short": "02", "classTag": "DTH", "curriculum": _json("curriculum-7480201.json")},
]


def term_of(cohort: int, index: int) -> dict[str, Any]:
    """Học kỳ thứ `index` (1, 2, …) của khóa `cohort` → năm học + kỳ."""
    year = cohort + (index - 1) // 2
    term = (index - 1) % 2 + 1
    return {"year": year, "term": term, "code": f"{year}-{year + 1}-HK{term}"}


def current_index_of(cohort: int) -> int:
    """Học kỳ thứ mấy của khóa `cohort` tại học kỳ hiện tại."""
    return (CURRENT_YEAR - cohort) * 2 + CURRENT_TERM


def vn_date(iso: str) -> datetime:
    return datetime.fromisoformat(f"{iso}+07:00").astimezone(UTC)


def plan_of(program: dict[str, Any], index: int) -> list[dict[str, Any]]:
    """Các học phần của học kỳ thứ `index` trong CTĐT (rỗng nếu không có)."""
    return next((s["courses"] for s in program["curriculum"]["semesters"] if s["index"] == index), [])


def clamp(x: float) -> float:
    """`Math.min(10, Math.max(0, Math.round(x * 10) / 10))` — làm tròn kiểu JS (0,25 → 0,3), KHÔNG kiểu ngân hàng."""
    return min(10, max(0, js_round(x * 10) / 10))


def stamp(docs: list[Doc]) -> list[Doc]:
    ts = timestamp()
    return [{**d, "createdAt": ts, "updatedAt": ts} for d in docs]


async def wipe(db: AsyncDatabase[Doc]) -> None:
    existing = set(await db.list_collection_names())
    for name in WIPE:
        if name in existing:
            await db[name].delete_many({})
    await ensure_indexes(db)  # unique index phải có TRƯỚC khi ghi


async def seed(db: AsyncDatabase[Doc]) -> dict[str, Any]:
    rng = Random(SEED)
    await wipe(db)

    # ---------------- 1. danh mục công khai ----------------
    faculty_rows = [{k: f[k] for k in ("name", "slug", "type", "website")} for f in _json("faculties.json")]
    faculties = stamp(faculty_rows)
    await db["faculties"].insert_many(faculties)
    it_faculty = next(f for f in faculties if f["slug"] == "khoa-cong-nghe-thong-tin")
    program_codes = {p["code"] for p in PROGRAMS}
    majors = stamp(
        [
            {
                "code": m["code"],
                "name": m["name"],
                "nameEn": m.get("nameEn", ""),
                "facultyId": it_faculty["_id"] if m["code"] in program_codes else None,
            }
            for m in _json("majors.json")["majors"]
        ]
    )
    await db["majors"].insert_many(majors)
    major_by_code = {m["code"]: m for m in majors}

    news = [n for n in _json("news.json") if n["category"] in NEWS_CATEGORY_SLUGS]
    await db["news"].insert_many(
        stamp(
            [
                {
                    "slug": js_trim(n["slug"]),
                    "title": js_trim(n["title"]),
                    "tag": n.get("tag"),
                    "category": n["category"],
                    "publishedAt": datetime.fromisoformat(n["publishedAt"]).astimezone(UTC),
                    "views": n["views"] if n.get("views") is not None else 0,
                    "excerpt": n.get("excerpt") or "",
                    "contentHtml": n.get("contentHtml") or "",
                    "thumbnail": n.get("thumbnail"),
                    "attachments": [{"name": a["name"], "url": a["url"]} for a in n.get("attachments") or []],
                    "sourceUrl": n.get("sourceUrl"),
                    "sourceName": NTT_SOURCE_NAME,
                    "isPublished": True,
                }
                for n in news
            ]
        )
    )

    # ---------------- 2. học phần + CTĐT (mô phỏng) ----------------
    course_by_code: dict[str, dict[str, Any]] = {}
    for p in PROGRAMS:
        for s in p["curriculum"]["semesters"]:
            for c in s["courses"]:
                if c["code"] not in course_by_code:
                    course_by_code[c["code"]] = {
                        "_id": ObjectId(),
                        "code": c["code"],
                        "name": c["name"],
                        "credits": c["credits"],
                        "prereqCodes": c["prerequisites"],
                    }
    general = re.compile(r"^(GE|MA)")
    await db["courses"].insert_many(
        stamp(
            [
                {
                    "_id": c["_id"],
                    "code": c["code"],
                    "name": c["name"],
                    "credits": c["credits"],
                    "facultyId": None if general.match(c["code"]) else it_faculty["_id"],
                    "description": "",
                    "prerequisites": [
                        {"courseId": course_by_code[code]["_id"], "minScore": 4} for code in c["prereqCodes"]
                    ],
                    "isActive": True,
                }
                for c in course_by_code.values()
            ]
        )
    )
    await db["curriculums"].insert_many(
        stamp(
            [
                {
                    "majorId": major_by_code[p["code"]]["_id"],
                    "cohort": cohort,
                    "name": f"{p['curriculum']['majorName']} — khóa {cohort}",
                    "totalCredits": p["curriculum"]["totalCredits"],
                    "source": "mo-phong",
                    "officialUrl": p["curriculum"]["officialUrl"],
                    "semesters": [
                        {
                            "index": s["index"],
                            "courses": [
                                {"courseId": course_by_code[c["code"]]["_id"], "type": c.get("type", "bat-buoc")}
                                for c in s["courses"]
                            ],
                        }
                        for s in p["curriculum"]["semesters"]
                    ],
                }
                for p in PROGRAMS
                for cohort in COHORTS
            ]
        )
    )

    # ---------------- 3. học kỳ ----------------
    term_codes: dict[str, dict[str, Any]] = {}
    for cohort in COHORTS:
        for i in range(1, current_index_of(cohort) + 1):
            t = term_of(cohort, i)
            term_codes.setdefault(t["code"], t)
    semesters = stamp(
        [
            {
                "code": code,
                "name": f"Học kỳ {t['term']} năm học {t['year']}–{t['year'] + 1}",
                "academicYear": f"{t['year']}-{t['year'] + 1}",
                "term": t["term"],
                "startDate": vn_date(f"{t['year']}-09-01T00:00:00")
                if t["term"] == 1
                else vn_date(f"{t['year'] + 1}-02-15T00:00:00"),
                "endDate": vn_date(f"{t['year'] + 1}-01-20T23:59:59")
                if t["term"] == 1
                else vn_date(f"{t['year'] + 1}-06-30T23:59:59"),
                "minCredits": 10,
                "maxCredits": 25,
                "isCurrent": t["year"] == CURRENT_YEAR and t["term"] == CURRENT_TERM,
            }
            for code, t in sorted(term_codes.items())  # mã ASCII cùng cấu trúc → thứ tự như localeCompare
        ]
    )
    # Gđ 14: học phí MINH HỌA chỉ cho học kỳ hiện tại (Enrollment của seed chỉ có ở học kỳ này; giao diện ghi
    # "tham khảo")
    for s in semesters:
        if s["isCurrent"]:
            s["tuitionPerCredit"] = 1_000_000
            s["tuitionDueAt"] = vn_date("2027-03-15T23:59:59")
    await db["semesters"].insert_many(semesters)
    semester_by_code = {s["code"]: s for s in semesters}
    current = next(s for s in semesters if s["isCurrent"])

    # ---------------- 4. tài khoản (mật khẩu demo băm 1 lần, cùng định dạng scrypt của Better Auth) ----------------
    password_hash = await hash_password(DEMO_PASSWORD)
    users: list[Doc] = []

    def account(username: str, name: str, role: str) -> ObjectId:
        uid = ObjectId()
        users.append(
            {
                "_id": uid,
                "name": name,
                "email": f"{username}@{EMAIL_DOMAIN}".lower(),
                "emailVerified": True,
                "username": js_trim(username).lower(),
                "displayUsername": js_trim(username),
                "role": role,
            }
        )
        return uid

    account(DEMO_ADMIN, "Quản trị Phòng Đào tạo", "admin")
    lecturer_seeds = []
    for i in range(LECTURER_COUNT):
        code = f"gv{i + 1:03d}"
        name = vietnamese_name(rng)
        lecturer_seeds.append({"code": code, "name": name, "title": rng.pick(TITLES)})
    lecturers = stamp(
        [
            {
                "userId": account(lec["code"], lec["name"], "lecturer"),
                "lecturerCode": lec["code"],
                "fullName": lec["name"],
                "facultyId": it_faculty["_id"],
                "academicTitle": lec["title"],
            }
            for lec in lecturer_seeds
        ]
    )

    student_seeds: list[dict[str, Any]] = []
    for cohort in COHORTS:
        for program in PROGRAMS:
            for n in range(1, STUDENTS_PER_GROUP + 1):
                code = f"{cohort % 100}51{program['short']}{n:04d}"
                name = vietnamese_name(rng)
                ability = 8.3 if code == DEMO_STUDENT else min(9.3, max(5.2, rng.normal(7, 0.9)))
                class_name = f"{cohort % 100}{program['classTag']}{1 if n <= STUDENTS_PER_GROUP / 2 else 2}"
                seed_row = {"code": code, "name": name, "cohort": cohort, "program": program, "ability": ability}
                student_seeds.append({**seed_row, "className": class_name})
    if not any(s["code"] == DEMO_STUDENT for s in student_seeds):
        raise RuntimeError(f"Thiếu SV demo {DEMO_STUDENT} trong dữ liệu sinh.")
    students = stamp(
        [
            {
                "userId": account(s["code"], s["name"], "student"),
                "studentCode": s["code"],
                "fullName": s["name"],
                "majorId": major_by_code[s["program"]["code"]]["_id"],
                "cohort": s["cohort"],
                "className": s["className"],
                "status": "dang-hoc",
                "enrollmentRevision": 0,
            }
            for s in student_seeds
        ]
    )
    users = stamp(users)
    await db["user"].insert_many(users)
    ts = timestamp()
    await db["account"].insert_many([credential_doc(u["_id"], password_hash, ts) for u in users])
    await db["lecturers"].insert_many(lecturers)
    await db["students"].insert_many(students)

    # ---------------- 5. điểm các học kỳ đã qua ----------------
    grade_docs: list[Doc] = []
    scores_by_student: dict[str, list[dict[str, Any]]] = {}
    for student, s in zip(students, student_seeds, strict=True):
        scores: list[dict[str, Any]] = []
        for index in range(1, current_index_of(s["cohort"])):
            semester = semester_by_code[term_of(s["cohort"], index)["code"]]
            for c in plan_of(s["program"], index):
                course = course_by_code[c["code"]]
                target = clamp(rng.normal(s["ability"], 1.1))
                if s["code"] == DEMO_STUDENT:
                    target = max(target, 6.5)  # SV demo: đạt hết để demo đăng ký trọn vẹn
                attendance = clamp(target + 1.5 + rng.normal(0, 0.5))
                midterm = clamp(rng.normal(target, 0.8))
                final = clamp((target * 100 - attendance * 10 - midterm * 30) / 60)
                final_score = compute_final_score({"attendance": attendance, "midterm": midterm, "final": final})
                assert final_score is not None
                letter = to_letter_grade(final_score)
                grade_docs.append(
                    {
                        "studentId": student["_id"],
                        "courseId": course["_id"],
                        "semesterId": semester["_id"],
                        "classSectionId": None,
                        "credits": course["credits"],
                        "attendance": js_num(attendance),
                        "midterm": js_num(midterm),
                        "final": js_num(final),
                        "weights": dict(WEIGHTS),
                        "finalScore": js_num(final_score),
                        "letter": letter["letter"],
                        "gpa4": js_num(letter["gpa4"]),
                        "isLocked": True,
                        "enteredBy": lecturers[rng.int(0, len(lecturers) - 1)]["_id"],
                    }
                )
                scores.append({"courseId": str(course["_id"]), "finalScore": final_score})
        scores_by_student[str(student["_id"])] = scores
    await db["grades"].insert_many(stamp(grade_docs))

    # ---------------- 6. lớp học phần học kỳ hiện tại ----------------
    # nhóm kế hoạch = (ngành, học kỳ thứ i) của các khóa đang học
    offered: dict[str, dict[str, Any]] = {}
    for cohort in COHORTS:
        index = current_index_of(cohort)
        for p in PROGRAMS:
            for c in plan_of(p, index):
                entry = offered.setdefault(c["code"], {"code": c["code"], "groups": [], "students": 0})
                entry["groups"].append(f"{p['code']}@{index}")
                entry["students"] += STUDENTS_PER_GROUP
    requests: list[SectionRequest] = []
    for o in sorted(offered.values(), key=lambda o: (-len(o["groups"]), o["code"])):
        big = course_by_code[o["code"]]["credits"] >= 10  # khóa luận: 1 lớp lớn
        count = 1 if big else math.ceil(o["students"] / 30)
        requests.extend({"courseCode": o["code"], "sectionNo": k + 1, "groups": o["groups"]} for k in range(count))
    placed = allocate_schedule(requests, rng)
    all_weeks = list(range(1, 16))
    section_docs: list[Doc] = []
    for i, p in enumerate(placed):
        course = course_by_code[p["courseCode"]]
        session = SESSIONS[p["block"]["session"]]
        section_docs.append(
            {
                "_id": ObjectId(),
                "semesterId": current["_id"],
                "courseId": course["_id"],
                "code": f"{p['courseCode']}-{p['sectionNo']:02d}",
                "lecturerId": lecturers[i % len(lecturers)]["_id"],
                "capacity": 50 if course["credits"] >= 10 else 40,
                "enrolledCount": 0,
                "minToOpen": 15,
                "schedule": [
                    {
                        "dayOfWeek": p["block"]["day"],
                        "startPeriod": session["start"],
                        "endPeriod": session["end"],
                        "weeks": list(all_weeks),
                        "room": p["room"],
                    }
                ],
                "status": "open",
            }
        )
    # GV xoay vòng như seed gốc; lớp trùng giờ với lớp GV đó đã nhận → GV kế tiếp đang rảnh (16/11, `lecturers.py`)
    lecturer_ids = assign_lecturers(section_docs, [x["_id"] for x in lecturers])
    for sec, lecturer_id in zip(section_docs, lecturer_ids, strict=True):
        sec["lecturerId"] = lecturer_id

    # ---------------- 7. đăng ký sẵn (dùng CHÍNH các luật 2–6 để bảo đảm dữ liệu hợp lệ) ----------------
    sections_by_course: dict[str, list[Doc]] = {}
    for sec in section_docs:
        sections_by_course.setdefault(sec["code"].split("-")[0], []).append(sec)
    enrollment_docs: list[Doc] = []
    rejected_by_rules = 0
    for student, s in zip(students, student_seeds, strict=True):
        if s["code"] == DEMO_STUDENT or not rng.chance(ENROLL_RATE):
            continue
        index = current_index_of(s["cohort"])
        section_no = rng.int(1, 2)
        best = build_best_scores(scores_by_student.get(str(student["_id"]), []))  # type: ignore[arg-type]
        enrolled: list[Any] = []
        for c in plan_of(s["program"], index):
            options = sections_by_course.get(c["code"], [])
            section = next(
                (x for x in options if x["code"].endswith(f"-{section_no:02d}")), options[0] if options else None
            )
            if section is None:
                continue
            course = course_by_code[c["code"]]
            info: Any = {
                "id": str(section["_id"]),
                "code": section["code"],
                "courseId": str(course["_id"]),
                "courseCode": course["code"],
                "courseName": course["name"],
                "credits": course["credits"],
                "capacity": section["capacity"],
                "enrolledCount": section["enrolledCount"],
                "status": "open",
                "schedule": section["schedule"],
            }
            violations = evaluate_registration(
                {
                    "section": info,
                    "prerequisites": [
                        {"courseId": str(course_by_code[code]["_id"]), "code": code, "name": "", "minScore": 4}
                        for code in course["prereqCodes"]
                    ],
                    "scores": best,
                    "enrolled": enrolled,
                    "limits": {"minCredits": current["minCredits"], "maxCredits": current["maxCredits"]},
                }
            )
            if violations:
                rejected_by_rules += 1
                continue
            section["enrolledCount"] += 1
            enrolled.append(
                {
                    "classSectionId": info["id"],
                    "classCode": info["code"],
                    "courseId": info["courseId"],
                    "courseName": info["courseName"],
                    "credits": info["credits"],
                    "schedule": info["schedule"],
                }
            )
            enrollment_docs.append(
                {
                    "studentId": student["_id"],
                    "classSectionId": section["_id"],
                    "semesterId": current["_id"],
                    "courseId": course["_id"],
                    "credits": course["credits"],
                }
            )

    # Tình huống demo trong kế hoạch của SV demo (KTPM, khóa 2024): 1 lớp SẮP ĐẦY, 1 lớp ĐÃ ĐẦY (lớp kia còn chỗ)
    demo = next(s for s in student_seeds if s["code"] == DEMO_STUDENT)
    demo_plan = plan_of(demo["program"], current_index_of(demo["cohort"]))
    with_two = [
        lst
        for lst in (sections_by_course.get(c["code"], []) for c in demo_plan)
        if len(lst) >= 2 and lst[0]["enrolledCount"] > 0
    ]
    if len(with_two) > 0:
        with_two[0][0]["capacity"] = with_two[0][0]["enrolledCount"] + 2  # sắp đầy
    if len(with_two) > 1:
        with_two[1][0]["capacity"] = with_two[1][0]["enrolledCount"]  # đã đầy

    await db["classsections"].insert_many(stamp(section_docs))
    await db["enrollments"].insert_many(stamp(enrollment_docs))

    # ---------------- 8. đợt đăng ký (đang mở, còn mở qua ngày bảo vệ) ----------------
    now = timestamp()
    open_at = now - timedelta(hours=24)
    close_at = max(vn_date("2026-12-31T23:59:00"), now + timedelta(days=30))
    await db["registrationperiods"].insert_one(
        {
            "semesterId": current["_id"],
            "name": "Đợt 1 — đăng ký học phần HK2 2026–2027",
            "openAt": open_at,
            "closeAt": close_at,
            "cancelDeadline": close_at - timedelta(days=7),
            "targetCohorts": [],
            "targetMajorIds": [],
            "createdAt": now,
            "updatedAt": now,
        }
    )

    # ---------------- 9. kiểm tra bất biến ----------------
    problems: list[str] = []
    seats = await db["classsections"].find({"semesterId": current["_id"]}).to_list()
    room_slots: set[str] = set()
    for sec in seats:
        real = await db["enrollments"].count_documents({"classSectionId": sec["_id"]})
        if real != sec["enrolledCount"]:
            problems.append(f"{sec['code']}: sĩ số {sec['enrolledCount']} ≠ {real} đăng ký")
        if sec["enrolledCount"] > sec["capacity"]:
            problems.append(f"{sec['code']}: vượt sĩ số")
        for slot in sec["schedule"]:
            k = f"{slot['dayOfWeek']}-{slot['startPeriod']}-{slot['room']}"
            if k in room_slots:
                problems.append(f"Trùng phòng {slot['room']} (thứ {slot['dayOfWeek']}, tiết {slot['startPeriod']})")
            room_slots.add(k)
    problems.extend(lecturer_conflicts(seats))
    if problems:
        raise RuntimeError("Dữ liệu seed vi phạm bất biến:\n  " + "\n  ".join(problems))
    if not any(x["studentCode"] == DEMO_STUDENT for x in students) or not any(
        x["lecturerCode"] == DEMO_LECTURER for x in lecturers
    ):
        raise RuntimeError("Thiếu tài khoản demo.")

    fail_rate = sum(1 for g in grade_docs if g["finalScore"] < 4) / len(grade_docs)
    return {
        "counts": {
            "Khoa/viện/trung tâm": len(faculties),
            "Ngành": len(majors),
            "Tin tức": len(news),
            "Học phần": len(course_by_code),
            "CTĐT (mô phỏng)": len(PROGRAMS) * len(COHORTS),
            "Học kỳ": len(semesters),
            "Tài khoản": len(users),
            "Giảng viên": len(lecturers),
            "Sinh viên": len(students),
            "Điểm học phần": len(grade_docs),
            "Lớp học phần (HK hiện tại)": len(section_docs),
            "Đăng ký sẵn": len(enrollment_docs),
        },
        "failRate": fail_rate,
        "rejected": rejected_by_rules,
        "closeAt": close_at,
    }


async def main(force: bool) -> None:
    sys.stdout.reconfigure(encoding="utf-8")  # type: ignore[union-attr]
    if settings.node_env == "production" and not force:
        raise SystemExit("Từ chối seed khi NODE_ENV=production (seed XÓA SẠCH dữ liệu). Thêm --force nếu chắc chắn.")
    t0 = time.perf_counter()
    db = get_database()
    print(f'Seed vào database "{db.name}" — xóa sạch dữ liệu cũ…')
    try:
        out = await seed(db)
    finally:
        await close_client()
    width = max(len(k) for k in out["counts"])
    for k, v in out["counts"].items():
        print(f"  {k.ljust(width)}  {v}")
    print(f"Điểm F: {out['failRate'] * 100:.1f}% · Lượt đăng ký sẵn bị luật từ chối (bỏ qua): {out['rejected']}")
    close_vn = out["closeAt"].astimezone(datetime.now().astimezone().tzinfo)
    print(f"Đợt đăng ký mở đến {out['closeAt'] + timedelta(hours=7):%H:%M %d/%m/%Y} (giờ VN)" if close_vn else "")
    print(f"\nTài khoản demo (mật khẩu chung: {DEMO_PASSWORD}):")
    for a in DEMO_ACCOUNTS:
        print(f"  {a['label'].ljust(14)} {a['username']}")
    print(f"\n✔ Seed xong trong {time.perf_counter() - t0:.1f} giây. Bất biến sĩ số + phòng học + giờ giảng viên: OK.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Seed dữ liệu demo (XÓA SẠCH rồi tạo lại)")
    parser.add_argument("--force", action="store_true", help="cho phép chạy khi NODE_ENV=production")
    asyncio.run(main(parser.parse_args().force))
