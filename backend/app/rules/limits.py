"""LUẬT 4 (tín chỉ), LUẬT 5 (trùng học phần), LUẬT 6 (sĩ số) — bản Python của
`credit-limit.ts`, `duplicate-course.ts`, `capacity.ts`.
"""

from collections.abc import Sequence
from typing import TypedDict

from app.rules.types import RuleResult, pass_, violate

# ---------------------------------------------------------------- LUẬT 4 — tín chỉ


class CreditLimits(TypedDict):
    minCredits: int
    maxCredits: int


class CreditStatus(TypedDict):
    total: int
    belowMin: bool
    remaining: int


def check_credit_limit(current_credits: int, adding_credits: int, limits: CreditLimits) -> RuleResult:
    """Mức TỐI ĐA chặn cứng; mức TỐI THIỂU chỉ cảnh báo (SV luôn bắt đầu từ 0 tín chỉ) — `credit_status`."""
    total = current_credits + adding_credits
    if total <= limits["maxCredits"]:
        return pass_()
    return violate(
        "CREDIT_LIMIT_EXCEEDED",
        f"Vượt số tín chỉ tối đa: đã đăng ký {current_credits} + {adding_credits} = {total} tín chỉ, "
        f"tối đa {limits['maxCredits']} tín chỉ/học kỳ.",
    )


def credit_status(total_credits: int, limits: CreditLimits) -> CreditStatus:
    return {
        "total": total_credits,
        "belowMin": total_credits < limits["minCredits"],
        "remaining": max(0, limits["maxCredits"] - total_credits),
    }


# ---------------------------------------------------------------- LUẬT 5 — trùng học phần (+ idempotent)


class EnrolledRef(TypedDict):
    classSectionId: str
    classCode: str
    courseId: str


class DuplicateTarget(TypedDict):
    classSectionId: str
    courseId: str
    courseCode: str


def check_duplicate_course(target: DuplicateTarget, enrolled: Sequence[EnrolledRef]) -> RuleResult:
    """Đã đăng ký đúng lớp này → `ALREADY_ENROLLED` (bấm 2 lần không phải lỗi nghiêm trọng);
    lớp khác cùng học phần → `DUPLICATE_COURSE`. Tầng DB chặn thêm bằng unique index."""
    if any(e["classSectionId"] == target["classSectionId"] for e in enrolled):
        return violate("ALREADY_ENROLLED", "Bạn đã đăng ký lớp này rồi.")
    same = next((e for e in enrolled if e["courseId"] == target["courseId"]), None)
    if same is not None:
        return violate(
            "DUPLICATE_COURSE",
            f"Bạn đã đăng ký học phần {target['courseCode']} ở lớp {same['classCode']}. "
            "Hãy hủy lớp đó trước nếu muốn đổi lớp.",
        )
    return pass_()


# ---------------------------------------------------------------- LUẬT 6 — sĩ số

CLASS_FULL_MESSAGE = "Lớp đã đủ sĩ số. Vui lòng chọn lớp khác."


class Seats(TypedDict):
    enrolledCount: int
    capacity: int


def check_capacity(section: Seats) -> RuleResult:
    """⚠ Chỉ là kiểm tra SỚM. Đảm bảo THẬT là cập nhật nguyên tử có điều kiện `$expr enrolledCount < capacity`
    ở service (giữa lúc đọc và lúc ghi, người khác có thể đã lấy chỗ cuối)."""
    if section["enrolledCount"] < section["capacity"]:
        return pass_()
    return violate("CLASS_FULL", CLASS_FULL_MESSAGE)


def seats_left(section: Seats) -> int:
    return max(0, section["capacity"] - section["enrolledCount"])
