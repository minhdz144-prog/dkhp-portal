"""Bộ sinh "thị trường" nguyện vọng CÓ HẠT GIỐNG + ORACLE VÉT CẠN cho test T1–T8 (Gđ 12, phase 1).

Oracle KHÔNG dùng lại thuật toán của `app.allocation.bundle` (tham lam + nhánh-và-cận): nó duyệt MỌI tập con
học phần × MỌI cách chọn lớp rồi lấy phương án tốt nhất theo đúng ĐỊNH NGHĨA công bố (claude-02 mục 4):
  (1) vector có/không theo thứ tự nguyện vọng — lớn hơn theo từ điển là tốt hơn;
  (2) điểm phạt TKB thấp hơn;
  (3) phá hòa theo thứ tự ưu tiên: HP 1 lớp còn NHIỀU chỗ TẠI LƯỢT hơn → mã nhỏ hơn → id; rồi tới HP 2…
Chỉ chạy được trên bài nhỏ (≤ 4 học phần × ≤ 3 lớp) — đúng mục đích: chứng minh bản nhanh cho kết quả GIỐNG HỆT
bản vét cạn.

Ngoài ra có bộ sinh "giống seed" (304 SV) và "xấu nhất" (10 HP × 6 lớp, ít trùng) để ĐO thời gian (`bench`).
"""

import hashlib
import itertools
import random
import time
from collections.abc import Iterator, Sequence
from typing import Any

from app.allocation.timetable_score import penalty_of
from app.allocation.types import (
    AllocationInput,
    FixedSection,
    OfferedCourse,
    OfferedSection,
    Ordered,
    Participant,
    Pick,
    Prefs,
    WishCourse,
)
from app.rules.prerequisites import check_prerequisites
from app.rules.schedule_conflict import slots_conflict
from app.rules.types import Slot

ALL_WEEKS = list(range(1, 16))
ODD_WEEKS = list(range(1, 16, 2))
EVEN_WEEKS = list(range(2, 17, 2))
PREFS_OFF: Prefs = {
    "avoidEarly": False,
    "avoidEvening": False,
    "compactDays": False,
    "freeDay": None,
    "minimizeGaps": False,
}


def hex_of(text: str, n: int = 24) -> str:
    """Chuỗi hex tất định (giả id ObjectId / biên nhận) từ 1 nhãn."""
    return hashlib.sha256(text.encode()).hexdigest()[:n]


# ---------------------------------------------------------------- sinh dữ liệu
def gen_weeks(rng: random.Random) -> list[int]:
    r = rng.random()
    if r < 0.7:
        return list(ALL_WEEKS)
    return list(ODD_WEEKS) if r < 0.85 else list(EVEN_WEEKS)


def gen_slot(rng: random.Random, dense: bool = True) -> Slot:
    """`dense`: dồn vào 2 ngày, tiết 1–8 → nhiều trùng lịch (thị trường "khó")."""
    day = rng.randint(2, 3) if dense else rng.randint(2, 7)
    start = rng.randint(1, 6) if dense else rng.choice([1, 4, 7, 10, 13])
    end = min(16, start + rng.randint(0, 2))
    return {"dayOfWeek": day, "startPeriod": start, "endPeriod": end, "weeks": gen_weeks(rng)}


def gen_prefs(rng: random.Random) -> Prefs:
    return {
        "avoidEarly": rng.random() < 0.5,
        "avoidEvening": rng.random() < 0.5,
        "compactDays": rng.random() < 0.5,
        "freeDay": rng.choice([None, None, 2, 3, 4]),
        "minimizeGaps": rng.random() < 0.5,
    }


def gen_market(
    seed: int,
    *,
    students: tuple[int, int] = (2, 6),
    courses: tuple[int, int] = (2, 4),
    sections: tuple[int, int] = (1, 3),
    capacity: tuple[int, int] = (1, 2),
    dense: bool = True,
    pin: float = 0.3,
    extras: bool = True,
) -> AllocationInput:
    """Thị trường nhỏ ngẫu nhiên. `extras` = có lớp bị hủy, lớp đã đăng ký sẵn (cố định), tiên quyết,
    giới hạn tín chỉ chặt."""
    rng = random.Random(seed)
    n_courses = rng.randint(*courses)
    offered: list[OfferedCourse] = []
    offered_sections: list[OfferedSection] = []
    remaining: dict[str, int] = {}
    for k in range(n_courses):
        cid = f"c{k}"
        prerequisites: list[Any] = []
        if extras and rng.random() < 0.2:
            prerequisites.append({"courseId": "p0", "code": "PRE0", "name": "Tiên quyết", "minScore": 4})
        offered.append({"id": cid, "code": f"HP{k}", "credits": rng.randint(1, 4), "prerequisites": prerequisites})
        for j in range(rng.randint(*sections)):
            sid = f"{cid}-s{j}"
            cancelled = extras and rng.random() < 0.08
            offered_sections.append(
                {
                    "id": sid,
                    "code": f"HP{k}-0{j + 1}",
                    "courseId": cid,
                    "status": "cancelled" if cancelled else "open",
                    "schedule": [gen_slot(rng, dense) for _ in range(rng.randint(1, 2))],
                }
            )
            remaining[sid] = rng.randint(*capacity)
    by_course: dict[str, list[OfferedSection]] = {}
    for s in offered_sections:
        by_course.setdefault(s["courseId"], []).append(s)
    participants: list[Participant] = []
    for i in range(rng.randint(*students)):
        listed = rng.sample([c["id"] for c in offered], rng.randint(1, n_courses))
        wish: list[WishCourse] = []
        for cid in listed:
            ids = [s["id"] for s in by_course.get(cid, [])]
            pinned = rng.sample(ids, rng.randint(1, len(ids))) if ids and rng.random() < pin else []
            wish.append({"courseId": cid, "sectionIds": pinned})
        fixed: list[FixedSection] = []
        if extras and rng.random() < 0.25:
            # lớp đã đăng ký từ trước (đợt cũ) — đôi khi CÙNG học phần đang có trong nguyện vọng → luật 5
            fcid = rng.choice([c["id"] for c in offered]) if rng.random() < 0.3 else "f0"
            fixed.append(
                {
                    "sectionId": f"fx{i}",
                    "courseId": fcid,
                    "credits": rng.randint(1, 3),
                    "schedule": [gen_slot(rng, dense)],
                }
            )
        scores = {"p0": rng.choice([3.0, 4.0, 8.5])} if extras and rng.random() < 0.6 else {}
        participants.append(
            {
                "studentId": f"sv{i}",
                "cohort": rng.choice([2023, 2024, 2025]),
                "receipt": hex_of(f"receipt|{seed}|{i}", 64),
                "courses": wish,
                "prefs": gen_prefs(rng),
                "fixed": fixed,
                "scores": scores,
            }
        )
    return {
        "seed": hex_of(f"seed|{seed}", 64),
        "priority": rng.choice(["none", "cohort"]),
        "maxCredits": rng.randint(3, 9) if extras else 99,
        "courses": offered,
        "sections": offered_sections,
        "remaining": remaining,
        "participants": participants,
    }


def fixed_order(inp: AllocationInput) -> list[Ordered]:
    """Thứ tự CỐ ĐỊNH = thứ tự trong danh sách (T3, T4 — bỏ qua bốc thăm)."""
    return [{"participant": p, "tier": 0, "token": f"{i:064x}"} for i, p in enumerate(inp["participants"])]


# ---------------------------------------------------------------- oracle (định nghĩa công bố, duyệt vét cạn)
def sections_conflict(a: Sequence[Slot], b: Sequence[Slot]) -> bool:
    return any(slots_conflict(x, y) for x in a for y in b)


def open_accepted(inp: AllocationInput, wish: WishCourse) -> list[OfferedSection]:
    secs = sorted(
        (s for s in inp["sections"] if s["courseId"] == wish["courseId"] and s["status"] == "open"),
        key=lambda s: (s["code"], s["id"]),
    )
    return [s for s in secs if not wish["sectionIds"] or s["id"] in wish["sectionIds"]]


def static_reason(p: Participant, inp: AllocationInput, index: int) -> str | None:
    """Lý do loại TĨNH của học phần thứ `index` (không phụ thuộc chỗ còn): None = qua lọc."""
    wish = p["courses"][index]
    course = next((c for c in inp["courses"] if c["id"] == wish["courseId"]), None)
    if course is None or not open_accepted(inp, wish):
        return "CLASS_NOT_AVAILABLE"
    earlier = {w["courseId"] for w in p["courses"][:index]}
    if wish["courseId"] in {f["courseId"] for f in p["fixed"]} or wish["courseId"] in earlier:
        return "DUPLICATE_COURSE"
    if not check_prerequisites(course["prerequisites"], p["scores"])["ok"]:
        return "PREREQUISITE_NOT_MET"
    return None


def fixed_slots_of(p: Participant) -> list[Slot]:
    return [s for f in p["fixed"] for s in f["schedule"]]


def available(p: Participant, inp: AllocationInput, index: int, remaining: dict[str, int]) -> list[OfferedSection]:
    """Lớp chọn được của học phần thứ `index` tại lượt: chấp nhận, đang mở, còn chỗ, không trùng lớp đã đăng ký."""
    if static_reason(p, inp, index) is not None:
        return []
    fixed = fixed_slots_of(p)
    return [
        s
        for s in open_accepted(inp, p["courses"][index])
        if remaining.get(s["id"], 0) > 0 and not sections_conflict(s["schedule"], fixed)
    ]


def credits_of(inp: AllocationInput) -> dict[str, int]:
    return {c["id"]: c["credits"] for c in inp["courses"]}


def bundle_feasible(p: Participant, inp: AllocationInput, picked: Sequence[tuple[str, OfferedSection]]) -> bool:
    credits = credits_of(inp)
    total = sum(f["credits"] for f in p["fixed"]) + sum(credits[cid] for cid, _ in picked)
    if total > inp["maxCredits"]:
        return False
    return not any(
        sections_conflict(a["schedule"], b["schedule"]) for (_, a), (_, b) in itertools.combinations(picked, 2)
    )


def oracle_best(p: Participant, inp: AllocationInput, remaining: dict[str, int]) -> tuple[list[Pick], int]:
    """Gói tốt nhất theo ĐỊNH NGHĨA — duyệt mọi tập con × mọi lớp. Trả (picks theo thứ tự nguyện vọng, phạt)."""
    options = [(w["courseId"], available(p, inp, i, remaining)) for i, w in enumerate(p["courses"])]
    fixed = fixed_slots_of(p)
    best: tuple[Any, ...] | None = None
    best_picks: list[Pick] = []
    best_pen = penalty_of(fixed, p["prefs"])
    for choice in itertools.product(*[[None, *secs] for _, secs in options]):
        picked = [(cid, s) for (cid, _), s in zip(options, choice, strict=True) if s is not None]
        if not bundle_feasible(p, inp, picked):
            continue
        pen = penalty_of(fixed + [x for _, s in picked for x in s["schedule"]], p["prefs"])
        # phá hòa THEO THỨ TỰ ƯU TIÊN: HP 1 lớp nhiều chỗ hơn → mã nhỏ hơn → id; rồi mới tới HP 2…
        key = (
            tuple(0 if s is not None else 1 for s in choice),
            pen,
            tuple((-remaining[s["id"]], s["code"], s["id"]) for _, s in picked),
        )
        if best is None or key < best:
            best = key
            best_picks = [{"courseId": cid, "sectionId": s["id"]} for cid, s in picked]
            best_pen = pen
    return best_picks, best_pen


def oracle_reason(
    p: Participant, inp: AllocationInput, remaining: dict[str, int], index: int, picks: Sequence[Pick]
) -> str | None:
    """Mã lý do ĐÚNG cho học phần thứ `index` (claude-02 mục 4.5), biết các học phần ưu tiên cao hơn đã nhận (`picks`).
    None = lẽ ra phải nhận được."""
    reason = static_reason(p, inp, index)
    if reason is not None:
        return reason
    wish = p["courses"][index]
    if all(remaining.get(s["id"], 0) <= 0 for s in open_accepted(inp, wish)):
        return "CLASS_FULL"
    order = {w["courseId"]: i for i, w in enumerate(p["courses"])}
    higher = [pk for pk in picks if order[pk["courseId"]] < index]
    credits = credits_of(inp)
    total = (
        sum(f["credits"] for f in p["fixed"])
        + sum(credits[pk["courseId"]] for pk in higher)
        + credits[wish["courseId"]]
    )
    if total > inp["maxCredits"]:
        return "CREDIT_LIMIT_EXCEEDED"
    # trùng lịch: TẬP (HP ưu tiên cao hơn đã nhận) ∪ {HP này} không có cách chọn lớp nào — duyệt vét cạn
    domains = [available(p, inp, order[pk["courseId"]], remaining) for pk in higher] + [
        available(p, inp, index, remaining)
    ]
    ids = [pk["courseId"] for pk in higher] + [wish["courseId"]]
    for combo in itertools.product(*domains):
        if bundle_feasible(p, inp, list(zip(ids, combo, strict=True))):
            return None
    return "SCHEDULE_CONFLICT"


def utility(p: Participant, inp: AllocationInput, picks: Sequence[Pick]) -> tuple[tuple[int, ...], int]:
    """Giá trị THẬT của 1 gói với SV `p` (càng lớn càng tốt): (vector có/không theo nguyện vọng thật, −phạt).
    Lớp không thuộc nguyện vọng thật / không được chấp nhận bị BỎ (SV tự hủy lớp mình không muốn —
    gói bỏ bớt vẫn khả thi)."""
    wanted = {w["courseId"]: w for w in p["courses"]}
    by_id = {s["id"]: s for s in inp["sections"]}
    kept = [
        pk
        for pk in picks
        if pk["courseId"] in wanted
        and (not wanted[pk["courseId"]]["sectionIds"] or pk["sectionId"] in wanted[pk["courseId"]]["sectionIds"])
    ]
    got = {pk["courseId"] for pk in kept}
    vector = tuple(1 if w["courseId"] in got else 0 for w in p["courses"])
    slots = fixed_slots_of(p) + [x for pk in kept for x in by_id[pk["sectionId"]]["schedule"]]
    return vector, -penalty_of(slots, p["prefs"])


def acceptable_bundles(p: Participant, inp: AllocationInput) -> list[list[Pick]]:
    """Mọi gói SV `p` chấp nhận được (bỏ qua tranh chấp chỗ — chỉ lớp còn chỗ lúc đầu)."""
    options = [(w["courseId"], available(p, inp, i, inp["remaining"])) for i, w in enumerate(p["courses"])]
    out: list[list[Pick]] = []
    for choice in itertools.product(*[[None, *secs] for _, secs in options]):
        picked = [(cid, s) for (cid, _), s in zip(options, choice, strict=True) if s is not None]
        if bundle_feasible(p, inp, picked):
            out.append([{"courseId": cid, "sectionId": s["id"]} for cid, s in picked])
    return out


def capacity_ok(inp: AllocationInput, bundles: Sequence[Sequence[Pick]]) -> bool:
    used: dict[str, int] = {}
    for b in bundles:
        for pk in b:
            used[pk["sectionId"]] = used.get(pk["sectionId"], 0) + 1
    return all(n <= inp["remaining"].get(sid, 0) for sid, n in used.items())


def misreports(
    p: Participant, inp: AllocationInput, rng: random.Random, prefs_options: int = 5
) -> Iterator[Participant]:
    """Mọi cách KHAI GIAN của 1 SV (T3): thứ tự × tập con học phần × lớp chấp nhận {tất cả, từng lớp} × sở thích
    {thật, tắt hết, ngẫu nhiên…}."""
    true_ids = [w["courseId"] for w in p["courses"]]
    section_ids = {c: [s["id"] for s in inp["sections"] if s["courseId"] == c] for c in true_ids}
    prefs_list: list[Prefs] = [p["prefs"], PREFS_OFF] + [gen_prefs(rng) for _ in range(max(0, prefs_options - 2))]
    for k in range(len(true_ids) + 1):
        for listed in itertools.permutations(true_ids, k):
            accept_options = [[[], *[[sid] for sid in section_ids[c]]] for c in listed]
            for accepts in itertools.product(*accept_options):
                wish: list[WishCourse] = [
                    {"courseId": c, "sectionIds": list(a)} for c, a in zip(listed, accepts, strict=True)
                ]
                for prefs in prefs_list:
                    yield {**p, "courses": wish, "prefs": prefs}


def tie_heavy_digests() -> str:
    """Mã kết quả gộp của 20 thị trường NHIỀU HÒA (sở thích tắt hết, sĩ số bằng nhau) — T5 chạy hàm này trong
    tiến trình con với PYTHONHASHSEED khác nhau: chỗ nào duyệt `set`/`dict` theo băm thay vì theo thứ tự đã sắp
    sẽ lộ ra ở đây."""
    from app.allocation.mechanism import allocate

    digests: list[str] = []
    for seed in range(20):
        inp = gen_market(
            seed + 11000,
            students=(3, 6),
            courses=(2, 4),
            sections=(2, 3),
            capacity=(3, 3),
            dense=False,
            pin=0.0,
            extras=False,
        )
        for p in inp["participants"]:
            p["prefs"] = dict(PREFS_OFF)  # type: ignore[assignment]
        digests.append(allocate(inp)["digest"])
    return hashlib.sha256("|".join(digests).encode()).hexdigest()


# ---------------------------------------------------------------- đo thời gian (không phải test)
def seedlike(seed: int = 1, n_students: int = 304) -> AllocationInput:
    """Giống dữ liệu demo: ~34 HP, 66 lớp sĩ số 40, lịch theo khối 3 tiết; SV cùng khóa-ngành có chung kế hoạch
    (tranh chấp thật)."""
    rng = random.Random(seed)
    blocks = [(d, s) for d in range(2, 8) for s in (1, 4, 7, 10, 13)]
    courses: list[OfferedCourse] = []
    sections: list[OfferedSection] = []
    remaining: dict[str, int] = {}
    for k in range(34):
        cid = hex_of(f"course{k}")
        courses.append({"id": cid, "code": f"SE{3000 + k}", "credits": rng.choice([2, 3, 3, 4]), "prerequisites": []})
        for j in range(1 if k >= 32 else 2):
            sid = hex_of(f"section{k}-{j}")
            slots: list[Slot] = []
            for d, st in rng.sample(blocks, rng.choice([1, 2])):
                slots.append({"dayOfWeek": d, "startPeriod": st, "endPeriod": st + 2, "weeks": list(ALL_WEEKS)})
            sections.append(
                {"id": sid, "code": f"SE{3000 + k}-0{j + 1}", "courseId": cid, "status": "open", "schedule": slots}
            )
            remaining[sid] = 40
    plans = [rng.sample([c["id"] for c in courses], 8) for _ in range(8)]
    participants: list[Participant] = []
    for i in range(n_students):
        plan = plans[i % 8]
        listed = rng.sample(plan, rng.randint(5, 7))
        wish: list[WishCourse] = []
        for cid in listed:
            ids = [s["id"] for s in sections if s["courseId"] == cid]
            wish.append({"courseId": cid, "sectionIds": [ids[0]] if rng.random() < 0.4 else []})
        participants.append(
            {
                "studentId": hex_of(f"student{i}"),
                "cohort": 2023 + i % 4,
                "receipt": hex_of(f"r{i}", 64),
                "courses": wish,
                "prefs": gen_prefs(rng),
                "fixed": [],
                "scores": {},
            }
        )
    return {
        "seed": hex_of("bench", 64),
        "priority": "cohort",
        "maxCredits": 25,
        "courses": courses,
        "sections": sections,
        "remaining": remaining,
        "participants": participants,
    }


def worst_case(seed: int = 2, n_students: int = 304, n_courses: int = 10, n_sections: int = 6) -> AllocationInput:
    """Đầu vào XẤU NHẤT API chấp nhận: mỗi SV 10 HP × 6 lớp, lịch rải đều + học cách tuần → rất ít trùng
    (không gian tìm kiếm lớn nhất); sĩ số dư (miền không co lại theo lượt); sở thích ngẫu nhiên."""
    rng = random.Random(seed)
    cells = [(d, st, w) for d in range(2, 8) for st in range(1, 16, 2) for w in ("odd", "even")]
    rng.shuffle(cells)
    courses: list[OfferedCourse] = []
    sections: list[OfferedSection] = []
    remaining: dict[str, int] = {}
    c = 0
    for k in range(n_courses):
        cid = hex_of(f"w-course{k}")
        courses.append({"id": cid, "code": f"WC{100 + k}", "credits": 2, "prerequisites": []})
        for j in range(n_sections):
            d, st, w = cells[c % len(cells)]
            c += 1
            sid = hex_of(f"w-section{k}-{j}")
            weeks = list(ODD_WEEKS) if w == "odd" else list(EVEN_WEEKS)
            sections.append(
                {
                    "id": sid,
                    "code": f"WC{100 + k}-0{j + 1}",
                    "courseId": cid,
                    "status": "open",
                    "schedule": [{"dayOfWeek": d, "startPeriod": st, "endPeriod": st + 1, "weeks": weeks}],
                }
            )
            remaining[sid] = n_students
    participants: list[Participant] = []
    for i in range(n_students):
        listed = rng.sample([cc["id"] for cc in courses], n_courses)
        participants.append(
            {
                "studentId": hex_of(f"w-student{i}"),
                "cohort": 2023 + i % 4,
                "receipt": hex_of(f"w-r{i}", 64),
                "courses": [{"courseId": cid, "sectionIds": []} for cid in listed],
                "prefs": gen_prefs(rng),
                "fixed": [],
                "scores": {},
            }
        )
    return {
        "seed": hex_of("worst", 64),
        "priority": "cohort",
        "maxCredits": 25,
        "courses": courses,
        "sections": sections,
        "remaining": remaining,
        "participants": participants,
    }


def bench() -> None:
    """In thời gian `allocate` trên 2 bộ dữ liệu 304 SV.
    Chạy tay: `uv run --directory backend python -m tests.allocation.market`."""
    from app.allocation.mechanism import allocate

    for name, inp in (("giống seed", seedlike()), ("xấu nhất 10×6", worst_case())):
        t0 = time.perf_counter()
        out = allocate(inp)
        dt = time.perf_counter() - t0
        st = out["stats"]
        print(
            f"{name}: {len(inp['participants'])} SV · {dt:.2f} s · nút {st['explored']:,} · truncated {st['truncated']}"
            f" · có hòa {st['studentsWithTies']} · chưa rõ hòa {st['tieUnknown']} · nhận {st['picks']} lớp"
        )


if __name__ == "__main__":
    bench()
