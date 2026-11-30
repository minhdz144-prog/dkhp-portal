"""LUẬT 3 — Không trùng lịch. Hai buổi trùng khi thỏa CẢ 3: cùng thứ, khoảng tiết giao nhau, có tuần học chung.

Điều kiện tuần cho phép 2 lớp học cách tuần (lẻ/chẵn) dùng chung khung giờ. (Bản TS: `schedule-conflict.ts`.)
"""

from collections.abc import Sequence
from typing import TypedDict

from app.rules.types import RuleResult, Slot, day_label, pass_, violate


class ScheduledSection(TypedDict):
    code: str
    courseName: str
    schedule: list[Slot]


class ScheduleConflict(TypedDict):
    with_: ScheduledSection
    slot: Slot
    other: Slot
    weeks: list[int]


def periods_overlap(a: Slot, b: Slot) -> bool:
    """[a1, a2] và [b1, b2] (gồm 2 đầu) giao nhau ⇔ a1 ≤ b2 và b1 ≤ a2."""
    return a["startPeriod"] <= b["endPeriod"] and b["startPeriod"] <= a["endPeriod"]


def shared_weeks(a: Slot, b: Slot) -> list[int]:
    weeks = set(a["weeks"])
    return sorted(w for w in dict.fromkeys(b["weeks"]) if w in weeks)


def slots_conflict(a: Slot, b: Slot) -> bool:
    return a["dayOfWeek"] == b["dayOfWeek"] and periods_overlap(a, b) and len(shared_weeks(a, b)) > 0


def find_schedule_conflict(target: ScheduledSection, enrolled: Sequence[ScheduledSection]) -> ScheduleConflict | None:
    """Xung đột ĐẦU TIÊN giữa lớp muốn đăng ký và các lớp đã đăng ký (None = không trùng)."""
    for section in enrolled:
        for slot in target["schedule"]:
            for other in section["schedule"]:
                if slots_conflict(slot, other):
                    return {"with_": section, "slot": slot, "other": other, "weeks": shared_weeks(slot, other)}
    return None


def format_overlap_periods(a: Slot, b: Slot) -> str:
    """Khoảng tiết giao nhau: "tiết 2–3" hoặc "tiết 3"."""
    frm = max(a["startPeriod"], b["startPeriod"])
    to = min(a["endPeriod"], b["endPeriod"])
    return f"tiết {frm}" if frm == to else f"tiết {frm}–{to}"


def format_weeks(weeks: Sequence[int]) -> str:
    """Rút gọn danh sách tuần: [1,2,3,5,7,8] → "1–3, 5, 7–8"."""
    parts: list[str] = []
    i = 0
    while i < len(weeks):
        j = i
        while j + 1 < len(weeks) and weeks[j + 1] == weeks[j] + 1:
            j += 1
        parts.append(f"{weeks[i]}" if i == j else f"{weeks[i]}–{weeks[j]}")
        i = j + 1
    return ", ".join(parts)


def check_schedule_conflict(target: ScheduledSection, enrolled: Sequence[ScheduledSection]) -> RuleResult:
    conflict = find_schedule_conflict(target, enrolled)
    if conflict is None:
        return pass_()
    slot, other, section = conflict["slot"], conflict["other"], conflict["with_"]
    return violate(
        "SCHEDULE_CONFLICT",
        f"Trùng lịch với lớp {section['code']} ({section['courseName']}): {day_label(slot['dayOfWeek'])}, "
        f"{format_overlap_periods(slot, other)}, tuần {format_weeks(conflict['weeks'])}.",
    )
