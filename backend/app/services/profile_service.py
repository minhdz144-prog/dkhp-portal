"""Hồ sơ của CHÍNH người đang đăng nhập (trang Tài khoản) — bản Python của `profile.service.ts` (T6.04 gói B).

Chỉ đọc; sửa hồ sơ do Phòng Đào tạo thực hiện.
"""

from pymongo.asynchronous.database import AsyncDatabase

from app.core.db import Doc
from app.domain.constants import ROLE_LABEL
from app.schemas.auth import CurrentUser
from app.schemas.common import to_object_id

STUDENT_STATUS_LABEL = {
    "dang-hoc": "Đang học",
    "bao-luu": "Bảo lưu",
    "tot-nghiep": "Tốt nghiệp",
    "thoi-hoc": "Thôi học",
}


async def get_my_profile(db: AsyncDatabase[Doc], actor: CurrentUser) -> list[dict[str, str]]:
    base = [
        {"label": "Họ và tên", "value": actor["name"]},
        {"label": "Tên đăng nhập", "value": actor["username"]},
        {"label": "Vai trò", "value": ROLE_LABEL[actor["role"]]},
    ]
    user_id = to_object_id(actor["id"])
    if user_id is None:
        return base
    if actor["role"] == "student":
        s = await db["students"].find_one({"userId": user_id})
        if s is None:
            return base
        major = await db["majors"].find_one({"_id": s["majorId"]}, {"name": 1, "code": 1})
        return [
            *base,
            {"label": "Mã sinh viên", "value": s["studentCode"]},
            {"label": "Ngành", "value": f"{major['name']} ({major['code']})" if major else "—"},
            {"label": "Khóa", "value": str(s["cohort"])},
            {"label": "Lớp sinh hoạt", "value": s.get("className") or "—"},
            {"label": "Tình trạng", "value": STUDENT_STATUS_LABEL.get(s.get("status") or "", "Đang học")},
        ]
    if actor["role"] == "lecturer":
        lec = await db["lecturers"].find_one({"userId": user_id})
        if lec is None:
            return base
        faculty = await db["faculties"].find_one({"_id": lec.get("facultyId")}, {"name": 1})
        return [
            *base,
            {"label": "Mã giảng viên", "value": lec["lecturerCode"]},
            {"label": "Học hàm / học vị", "value": lec.get("academicTitle") or "—"},
            {"label": "Khoa", "value": faculty["name"] if faculty else "—"},
        ]
    return base
