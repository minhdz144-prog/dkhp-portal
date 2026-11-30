"""Xếp lịch lớp học phần cho seed — bản Python của `scripts/seed/schedule.ts`.

- "Khung" = 1 thứ × 1 ca 3 tiết (Thứ 2–7 × tiết 1–3, 4–6, 7–9, 10–12) → 24 khung/tuần.
- Ràng buộc 1: trong cùng 1 "nhóm kế hoạch" (ngành × học kỳ thứ i), các lớp CÙNG SỐ THỨ TỰ (-01 với -01…) không trùng
  khung → sinh viên chọn trọn bộ -01 hoặc -02 là không trùng lịch.
- Ràng buộc 2: các lớp của cùng 1 học phần ở khung khác nhau → đổi lớp có ý nghĩa.
- Ràng buộc 3: không trùng phòng (cùng khung → phòng khác).
"""

from typing import TypedDict

from app.seed.random import Random

SESSIONS = ({"start": 1, "end": 3}, {"start": 4, "end": 6}, {"start": 7, "end": 9}, {"start": 10, "end": 12})
ROOMS = [f"{'ABCD'[b]}.{b + 1}0{r + 1}" for b in range(4) for r in range(6)]  # A.101…A.106, B.201…, 24 phòng


class Block(TypedDict):
    day: int
    session: int


ALL_BLOCKS: list[Block] = [{"day": day, "session": s} for day in (2, 3, 4, 5, 6, 7) for s in range(len(SESSIONS))]


class SectionRequest(TypedDict):
    courseCode: str
    sectionNo: int
    groups: list[str]


class PlacedSection(SectionRequest):
    block: Block
    room: str


def _key(b: Block) -> str:
    return f"{b['day']}-{b['session']}"


def allocate_schedule(requests: list[SectionRequest], rng: Random) -> list[PlacedSection]:
    used_by_group_section: dict[str, set[str]] = {}  # f"{group}#{sectionNo}" → khung đã dùng
    used_by_course: dict[str, set[str]] = {}
    rooms_in_block: dict[str, set[str]] = {}
    placed: list[PlacedSection] = []
    for req in requests:
        group_keys = [f"{g}#{req['sectionNo']}" for g in req["groups"]]
        course_used = used_by_course.get(req["courseCode"], set())

        def free(b: Block, course_used: set[str] = course_used, group_keys: list[str] = group_keys) -> bool:
            k = _key(b)
            if k in course_used:
                return False
            if any(k in used_by_group_section.get(g, set()) for g in group_keys):
                return False
            return len(rooms_in_block.get(k, set())) < len(ROOMS)

        # Như bản JS: xáo TOÀN BỘ khung (luôn tốn đúng số lần gọi `next()`) rồi mới lọc
        candidates = [b for b in rng.shuffle(ALL_BLOCKS) if free(b)]
        if not candidates:
            raise RuntimeError(f"Không xếp được lịch cho {req['courseCode']}-{req['sectionNo']} (hết khung trống).")
        block = candidates[0]
        k = _key(block)
        rooms = rooms_in_block.setdefault(k, set())
        room = next(r for r in ROOMS if r not in rooms)
        rooms.add(room)
        course_used.add(k)
        used_by_course[req["courseCode"]] = course_used
        for g in group_keys:
            used_by_group_section.setdefault(g, set()).add(k)
        placed.append({**req, "block": block, "room": room})
    return placed
