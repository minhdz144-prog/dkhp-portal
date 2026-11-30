""" "Vì sao mình chưa đăng ký được lớp X?" — trả ĐÚNG `(mã, câu)` của bộ luật, KHÔNG đăng ký, KHÔNG ghi gì.

Lặp lại phần KIỂM TRA TRƯỚC của `enrollment_service.register_class` (luật 1 → luật 2–6 → hàng chờ) bằng CHÍNH các hàm
đọc của lõi (chỉ import, không sửa tệp lõi). KHÔNG gọi `register_class`: nhánh công bằng của nó GHI
(`fill_from_waitlist` đôn người chờ). Khác `register_class` ở chỗ trả MỌI vi phạm — `violations[0]` là đúng cái
`register_class` sẽ trả
(`tests/assistant/test_explain_equivalence.py` canh: lõi đổi mà tệp này không đổi theo → đỏ).
"""

from datetime import datetime
from typing import Any, cast

from pymongo.asynchronous.database import AsyncDatabase

from app.core.db import Doc
from app.rules import evaluate_registration, pick_open_period
from app.schemas.auth import CurrentUser
from app.services import enrollment_service as core

NOT_FOUND: dict[str, Any] = {"found": False}


async def explain_for_student(
    db: AsyncDatabase[Doc], actor: CurrentUser, class_code: str, now: datetime
) -> dict[str, Any]:
    semester = await db["semesters"].find_one({"isCurrent": True}, {"_id": 1})
    if semester is None:
        return dict(NOT_FOUND)
    section = await db["classsections"].find_one({"semesterId": semester["_id"], "code": class_code}, {"_id": 1})
    student = await core._find_student(db, actor)  # pyright: ignore[reportPrivateUsage]
    if section is None or student is None:
        return dict(NOT_FOUND)  # cùng 1 câu cho mọi trường hợp "không thấy"
    loaded = await core.load_register_context(db, student, section["_id"])
    if not isinstance(loaded, core.RegisterContext):
        return dict(NOT_FOUND)
    ctx = loaded
    violations: list[dict[str, str]] = []

    # LUẬT 1 — đợt đăng ký + đối tượng (register_class dừng ở đây nếu vi phạm)
    picked = pick_open_period(ctx.periods, core._student_info(student), now)  # pyright: ignore[reportPrivateUsage]
    if picked.get("ok") is False:
        fail = cast(Any, picked)
        violations.append({"code": fail["code"], "message": fail["message"]})

    # LUẬT 2–6 — y hệt bước "kiểm tra trước" của register_class
    enrolled = await core.load_enrolled(db, student["_id"], ctx.section["semesterId"])
    sec = ctx.section
    pre = evaluate_registration(
        {
            "section": core._section_info(ctx, sec["capacity"], sec["enrolledCount"], sec.get("status")),  # pyright: ignore[reportPrivateUsage]
            "prerequisites": ctx.prerequisites,
            "scores": ctx.scores,
            "enrolled": enrolled,
            "limits": core._limits(ctx),  # pyright: ignore[reportPrivateUsage]
        }
    )
    # Hàng chờ — CHỈ ĐỌC
    has_queue = await db["waitlistentries"].find_one({"classSectionId": sec["_id"]}, {"_id": 1}) is not None
    for v in pre:
        message = core.WAITLIST_FULL_MESSAGE if v["code"] == "CLASS_FULL" and has_queue else v["message"]
        violations.append({"code": v["code"], "message": message})
    if not pre and has_queue:
        # Nhánh CÔNG BẰNG: lớp còn người chờ → chỗ trống (nếu có) thuộc về hàng chờ
        violations.append({"code": "CLASS_FULL", "message": core.WAITLIST_FULL_MESSAGE})

    waitlist: dict[str, Any] = {"hasQueue": has_queue}
    mine = await db["waitlistentries"].find_one({"classSectionId": sec["_id"], "studentId": student["_id"]})
    if mine is not None:
        waitlist["myPosition"] = await core._position(db, mine)  # pyright: ignore[reportPrivateUsage]
    return {
        "found": True,
        "classCode": sec["code"],
        "courseCode": ctx.course["code"],
        "courseName": ctx.course["name"],
        "credits": ctx.course["credits"],
        "ok": not violations,
        "violations": violations,
        "waitlist": waitlist,
    }
