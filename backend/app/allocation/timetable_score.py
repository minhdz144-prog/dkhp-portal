"""CHẤM ĐIỂM THỜI KHÓA BIỂU theo sở thích — port 1:1 `scoreTimetable` (T5.04).

Gốc: `src/server/rules/schedule-builder.ts:81-127`. `score_timetable` khớp bản TS từng trường + từng chữ của
`reasons` (bộ đối chiếu `timetable_score.json`, `npm run parity`).

`penalty_of` = CÙNG công thức nhưng sắp các buổi theo khóa chuẩn (thứ, tiết bắt đầu, tiết kết thúc, tuần) trước
khi tính: bản TS sắp ổn định chỉ theo tiết bắt đầu → 2 buổi cùng thứ, cùng tiết bắt đầu, khác tiết kết thúc (chỉ có
khi học cách tuần) thì "giờ trống" phụ thuộc buổi nào đứng trước trong mảng. Phân bổ dùng `penalty_of` để kết quả
KHÔNG phụ thuộc thứ tự đầu vào (T5).
"""

from collections.abc import Sequence
from itertools import pairwise

from app.allocation.types import Prefs, TimetableScore
from app.rules.types import Slot, day_label

W_EARLY = 3
W_EVENING = 4
W_DAY = 6
W_FREE_DAY_VIOLATED = 40
W_GAP = 1
WEEKDAYS = (2, 3, 4, 5, 6, 7)  # `freeDays` của TS chỉ xét Thứ 2–7


def is_early(slot: Slot) -> bool:
    return slot["startPeriod"] <= 3


def is_evening(slot: Slot) -> bool:
    return slot["startPeriod"] >= 13


def score_timetable(slots: Sequence[Slot], prefs: Prefs) -> TimetableScore:
    by_day: dict[int, list[Slot]] = {}
    for s in slots:
        by_day.setdefault(s["dayOfWeek"], []).append(s)
    early = sum(1 for s in slots if is_early(s))
    evening = sum(1 for s in slots if is_evening(s))
    gaps = 0
    for day_slots in by_day.values():
        ordered = sorted(day_slots, key=lambda s: s["startPeriod"])  # ổn định như Array.prototype.sort
        for prev, cur in pairwise(ordered):
            gaps += max(0, cur["startPeriod"] - prev["endPeriod"] - 1)
    days = len(by_day)
    free_days = [d for d in WEEKDAYS if d not in by_day]

    penalty = 0
    reasons: list[str] = []
    if prefs["avoidEarly"]:
        penalty += early * W_EARLY
        if early == 0:
            reasons.append("Không học tiết 1–3")
    if prefs["avoidEvening"]:
        penalty += evening * W_EVENING
        if evening == 0:
            reasons.append("Không học buổi tối")
    if prefs["compactDays"]:
        penalty += days * W_DAY
        reasons.append(f"Học {days} ngày/tuần")
    free_day = prefs["freeDay"]
    if free_day is not None:
        # Không đáp ứng được thì NÓI RÕ — tránh SV tưởng sở thích bị bỏ qua
        if free_day in by_day:
            penalty += W_FREE_DAY_VIOLATED
            reasons.append(f"Không trống được {day_label(free_day)}")
        else:
            reasons.append(f"Trống {day_label(free_day)}")
    if prefs["minimizeGaps"]:
        penalty += gaps * W_GAP
        reasons.append("Không có giờ trống giữa 2 buổi" if gaps == 0 else f"{gaps} tiết trống giữa các buổi")
    return {
        "penalty": penalty,
        "stats": {"days": days, "early": early, "evening": evening, "gaps": gaps, "freeDays": free_days},
        "reasons": reasons,
    }


def slot_key(slot: Slot) -> tuple[int, int, int, tuple[int, ...]]:
    return (slot["dayOfWeek"], slot["startPeriod"], slot["endPeriod"], tuple(slot["weeks"]))


def penalty_of(slots: Sequence[Slot], prefs: Prefs) -> int:
    """Mức phạt của `score_timetable` trên các buổi đã sắp theo `slot_key` — tính nhanh, không dựng câu lý do."""
    early = evening = gaps = days = 0
    free_used = False
    free_day = prefs["freeDay"]
    prev_day = -1
    prev_end = 0
    for s in sorted(slots, key=slot_key):
        day = s["dayOfWeek"]
        if is_early(s):
            early += 1
        if is_evening(s):
            evening += 1
        if day == prev_day:
            gaps += max(0, s["startPeriod"] - prev_end - 1)
        else:
            days += 1
            if day == free_day:
                free_used = True
        prev_day = day
        prev_end = s["endPeriod"]
    penalty = 0
    if prefs["avoidEarly"]:
        penalty += early * W_EARLY
    if prefs["avoidEvening"]:
        penalty += evening * W_EVENING
    if prefs["compactDays"]:
        penalty += days * W_DAY
    if free_day is not None and free_used:
        penalty += W_FREE_DAY_VIOLATED
    if prefs["minimizeGaps"]:
        penalty += gaps * W_GAP
    return penalty
