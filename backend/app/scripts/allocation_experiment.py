# ruff: noqa: E501 — tệp sinh BÁO CÁO: chuỗi văn bản tiếng Việt dài của bảng kết quả
"""THỰC NGHIỆM PHÂN BỔ NGUYỆN VỌNG (Gđ 12, T12.05) — so sánh cơ chế trên thị trường SINH, tất định theo hạt giống.

Chạy: `uv run --directory backend python -m app.scripts.allocation_experiment [--seeds 30] [--big] [--out ../docs/thuc-nghiem-phan-bo.md]`

Cơ chế (cùng thị trường, cùng hạt giống):
  A  FCFS "mạng lệch": nhóm 20% mạng chậm thường đến sau; mỗi SV bấm TỪNG lớp theo thứ tự ưu tiên (lớp đầu còn chỗ, không trùng)
  A' FCFS thứ tự đến ngẫu nhiên, chọn từng lớp
  B  bốc thăm + chọn từng lớp (CÙNG thứ tự với C → tách riêng tác dụng của "gói tốt nhất")
  C  bốc thăm + gói lớp tốt nhất (`allocate_in_order` — lõi T12.01)
  D  C + ưu tiên khóa cũ (nhóm theo khóa)
  E  "vòng rắn" (draft: mỗi vòng mỗi người lấy 1 học phần, đảo chiều mỗi vòng — kiểu HBS)
Giả định (ghi cả vào tệp kết quả): học phần độ đông lệch Zipf, 1 buổi/tuần/lớp, không tiên quyết, không lớp cố định, 25 TC tối đa.
"""

import argparse
import math
import random
import statistics
import sys
import time
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from itertools import permutations
from pathlib import Path

from app.allocation.lottery import lottery_order
from app.allocation.mechanism import allocate_in_order
from app.allocation.timetable_score import penalty_of
from app.allocation.types import AllocationInput, OfferedCourse, OfferedSection, Ordered, Participant, Prefs
from app.rules.schedule_conflict import slots_conflict
from app.rules.types import Slot

MAX_CREDITS = 25
WEEKS = list(range(1, 16))
STARTS = (1, 4, 7, 10, 13)


@dataclass
class World:
    inp: AllocationInput
    credits: dict[str, int]
    sections_of: dict[str, list[OfferedSection]]
    slow: set[str]
    seats: dict[str, int]
    by_id: dict[str, OfferedSection] = field(default_factory=dict[str, OfferedSection])


Assign = dict[str, list[tuple[str, str]]]  # studentId → [(courseId, sectionId)]


def gen_world(rng: random.Random, n: int, scarcity: float, m: int = 14) -> World:
    weights = [1 / (k + 1) ** 1.1 for k in range(m)]  # Zipf: học phần đầu đông nhất
    courses: list[OfferedCourse] = [
        {"id": f"C{k:02d}", "code": f"HP{k:02d}", "credits": rng.choice((2, 3, 3, 4)), "prerequisites": []}
        for k in range(m)
    ]
    participants: list[Participant] = []
    demand = [0] * m
    for i in range(n):
        want = rng.randint(3, min(6, m))
        chosen: list[int] = []
        pool = list(range(m))
        while len(chosen) < want:
            k = rng.choices(pool, weights=[weights[x] for x in pool])[0]
            chosen.append(k)
            pool.remove(k)
        for k in chosen:
            demand[k] += 1
        prefs: Prefs = {
            "avoidEarly": rng.random() < 0.3,
            "avoidEvening": rng.random() < 0.6,
            "compactDays": rng.random() < 0.5,
            "freeDay": rng.choice((None, None, None, 7)),
            "minimizeGaps": rng.random() < 0.5,
        }
        participants.append(
            {
                "studentId": f"S{i:05d}",
                "cohort": rng.choice((2022, 2023, 2024, 2025)),
                "receipt": f"{rng.getrandbits(256):064x}",
                "courses": [{"courseId": f"C{k:02d}", "sectionIds": []} for k in chosen],
                "prefs": prefs,
                "fixed": [],
                "scores": {},
            }
        )
    sections: list[OfferedSection] = []
    seats: dict[str, int] = {}
    for k in range(m):
        count = rng.randint(2, 4)
        cap = max(1, math.ceil(scarcity * demand[k] / count))
        for j in range(count):
            slot: Slot = {
                "dayOfWeek": rng.randint(2, 7),
                "startPeriod": rng.choice(STARTS),
                "endPeriod": 0,
                "weeks": WEEKS,
            }
            slot["endPeriod"] = slot["startPeriod"] + 2
            sid = f"C{k:02d}-{j + 1:02d}"
            sections.append({"id": sid, "code": sid, "courseId": f"C{k:02d}", "status": "open", "schedule": [slot]})
            seats[sid] = cap
    sections_of: dict[str, list[OfferedSection]] = {}
    for s in sections:
        sections_of.setdefault(s["courseId"], []).append(s)
    for p in participants:  # 30% học phần ghim 1–2 lớp chấp nhận (SV thích lớp/giờ cụ thể)
        for wc in p["courses"]:
            secs = sections_of[wc["courseId"]]
            if len(secs) >= 2 and rng.random() < 0.3:
                wc["sectionIds"] = sorted(s["id"] for s in rng.sample(secs, rng.randint(1, min(2, len(secs) - 1))))
    slow = {p["studentId"] for p in participants if rng.random() < 0.2}
    inp: AllocationInput = {
        "seed": f"{rng.getrandbits(256):064x}",
        "priority": "none",
        "maxCredits": MAX_CREDITS,
        "courses": courses,
        "sections": sections,
        "remaining": dict(seats),
        "participants": participants,
    }
    w = World(inp, {c["id"]: c["credits"] for c in courses}, sections_of, slow, seats)
    w.by_id = {s["id"]: s for s in sections}
    return w


def _fits(w: World, held: list[tuple[str, str]], sid: str, course: str) -> bool:
    if sum(w.credits[c] for c, _ in held) + w.credits[course] > MAX_CREDITS:
        return False
    slot = w.by_id[sid]["schedule"]
    return not any(slots_conflict(a, b) for _, h in held for a in w.by_id[h]["schedule"] for b in slot)


def _accepted(w: World, p: Participant, course: str) -> list[OfferedSection]:
    wc = next(c for c in p["courses"] if c["courseId"] == course)
    secs = w.sections_of[course]
    return [s for s in secs if not wc["sectionIds"] or s["id"] in wc["sectionIds"]]


def per_course_greedy(w: World, order: Sequence[Participant]) -> Assign:
    """Như SV bấm tay: theo thứ tự ưu tiên, lấy lớp chấp nhận ĐẦU TIÊN còn chỗ + không trùng (không nhìn cả gói)."""
    left = dict(w.seats)
    out: Assign = {}
    for p in order:
        held: list[tuple[str, str]] = []
        for wc in p["courses"]:
            for s in _accepted(w, p, wc["courseId"]):
                if left[s["id"]] > 0 and _fits(w, held, s["id"], wc["courseId"]):
                    left[s["id"]] -= 1
                    held.append((wc["courseId"], s["id"]))
                    break
        out[p["studentId"]] = held
    return out


def snake(w: World, order: Sequence[Participant]) -> Assign:
    """Vòng rắn: mỗi lượt lấy 1 học phần (ưu tiên cao nhất còn xếp được), đảo chiều mỗi vòng."""
    left = dict(w.seats)
    out: Assign = {p["studentId"]: [] for p in order}
    tried: dict[str, set[str]] = {p["studentId"]: set() for p in order}
    for r in range(max(len(p["courses"]) for p in order)):
        for p in order if r % 2 == 0 else list(reversed(order)):
            held = out[p["studentId"]]
            for wc in p["courses"]:
                c = wc["courseId"]
                if c in tried[p["studentId"]]:
                    continue
                pick = next((s for s in _accepted(w, p, c) if left[s["id"]] > 0 and _fits(w, held, s["id"], c)), None)
                tried[p["studentId"]].add(c)
                if pick is not None:
                    left[pick["id"]] -= 1
                    held.append((c, pick["id"]))
                    break
    return out


def bundles(w: World, ordered: Sequence[Ordered]) -> tuple[Assign, dict[str, int]]:
    res = allocate_in_order(ordered, w.inp)
    assign = {r["studentId"]: [(pk["courseId"], pk["sectionId"]) for pk in r["picks"]] for r in res["results"]}
    return assign, {"ties": res["stats"]["studentsWithTies"], "truncated": res["stats"]["truncated"]}


def metrics(w: World, assign: Assign, order: Sequence[Participant], *, swaps_rng: random.Random) -> dict[str, float]:
    ps = w.inp["participants"]
    pos = {p["studentId"]: i for i, p in enumerate(order)}
    holders: dict[str, list[str]] = {}
    for sid_, held in assign.items():
        for _, s in held:
            holders.setdefault(s, []).append(sid_)
    xs: list[float] = []
    first = full = empty = violations = 0
    for p in ps:
        held = assign[p["studentId"]]
        got = {c for c, _ in held}
        want = [wc["courseId"] for wc in p["courses"]]
        xs.append(sum(w.credits[c] for c in got) / sum(w.credits[c] for c in want))
        first += want[0] in got
        full += len(got) == len(want)
        empty += not got
        # VI PHẠM THỨ TỰ: còn lớp mình muốn + xếp vừa mà người ĐẾN SAU mình lại được (lẽ ra mình lấy trước)
        violations += any(
            any(pos[j] > pos[p["studentId"]] for j in holders.get(s["id"], []))
            for c in want
            if c not in got
            for s in _accepted(w, p, c)
            if _fits(w, held, s["id"], c)
        )
    n = len(ps)
    total = sum(xs)
    gini = sum(abs(a - b) for a in xs for b in xs) / (2 * n * total) if total else 0.0
    jain = total**2 / (n * sum(x * x for x in xs)) if total else 0.0
    # Cặp đổi lớp CÙNG học phần làm CẢ HAI giảm mức phạt thời khóa biểu (cải thiện Pareto còn bỏ sót) — lấy mẫu ≤ 2.000 cặp
    swaps = tested = 0
    by_course: dict[str, list[tuple[str, str]]] = {}
    for sid_, held in assign.items():
        for c, s in held:
            by_course.setdefault(c, []).append((sid_, s))
    prefs = {p["studentId"]: p["prefs"] for p in ps}
    pairs = [(a, b) for lst in by_course.values() for a in lst for b in lst if a[0] < b[0] and a[1] != b[1]]
    for (i, si), (j, sj) in swaps_rng.sample(pairs, min(2000, len(pairs))):
        tested += 1
        hi = [x for x in assign[i] if x[1] != si]
        hj = [x for x in assign[j] if x[1] != sj]
        ci = next(c for c, s in assign[i] if s == si)
        if not (_fits(w, hi, sj, ci) and _fits(w, hj, si, ci)):
            continue
        slots = lambda held, extra: [sl for _, s in held for sl in w.by_id[s]["schedule"]] + w.by_id[extra]["schedule"]  # noqa: E731
        before_i, before_j = penalty_of(slots(hi, si), prefs[i]), penalty_of(slots(hj, sj), prefs[j])
        if penalty_of(slots(hi, sj), prefs[i]) < before_i and penalty_of(slots(hj, si), prefs[j]) < before_j:
            swaps += 1
    seniors = [p for p in ps if p["cohort"] == min(q["cohort"] for q in ps)]
    slow = [p for p in ps if p["studentId"] in w.slow]
    normal = [p for p in ps if p["studentId"] not in w.slow]

    def full_pct(group: list[Participant]) -> float:
        ok = sum(len({c for c, _ in assign[p["studentId"]]}) == len(p["courses"]) for p in group)
        return 100 * ok / max(1, len(group))

    return {
        "first": 100 * first / n,
        "ratio": 100 * total / n,
        "full": 100 * full / n,
        "empty": float(empty),
        "gini": gini,
        "jain": jain,
        "violations": 100 * violations / n,
        "swaps": 100 * swaps / max(1, tested),
        "full_slow": full_pct(slow),
        "full_normal": full_pct(normal),
        "full_senior": full_pct(seniors),
    }


MECHS = ("A", "A'", "B", "C", "D", "E")


def run_seed(seed: int, n: int, scarcity: float) -> dict[str, dict[str, float]]:
    rng = random.Random(f"{seed}|{n}|{scarcity}")
    w = gen_world(rng, n, scarcity)
    ps = w.inp["participants"]
    arrival = sorted(ps, key=lambda p: rng.uniform(0.3, 1.0) if p["studentId"] in w.slow else rng.uniform(0.0, 0.7))
    shuffled = list(ps)
    rng.shuffle(shuffled)
    lot = lottery_order(ps, w.inp["seed"], "none")
    lot_ps = [o["participant"] for o in lot]
    tiered = lottery_order(ps, w.inp["seed"], "cohort")
    out: dict[str, dict[str, float]] = {}
    plan: list[tuple[str, Callable[[], tuple[Assign, dict[str, int]]], Sequence[Participant]]] = [
        ("A", lambda: (per_course_greedy(w, arrival), {}), arrival),
        ("A'", lambda: (per_course_greedy(w, shuffled), {}), shuffled),
        ("B", lambda: (per_course_greedy(w, lot_ps), {}), lot_ps),
        ("C", lambda: bundles(w, lot), lot_ps),
        ("D", lambda: bundles(w, tiered), [o["participant"] for o in tiered]),
        ("E", lambda: (snake(w, lot_ps), {}), lot_ps),
    ]
    for name, mech, order in plan:
        t = time.perf_counter()
        assign, extra = mech()
        elapsed = time.perf_counter() - t
        out[name] = (
            metrics(w, assign, order, swaps_rng=random.Random(seed))
            | {k: float(v) for k, v in extra.items()}
            | {"seconds": elapsed}
        )
    return out


def small_manipulation(seeds: int) -> dict[str, int]:
    """Bài NHỎ (6 SV, 4 học phần, lớp khan): thử MỌI hoán vị thứ tự khai báo của từng SV với thứ tự lượt CỐ ĐỊNH → có ai được
    gói tốt hơn (theo thứ tự THẬT, rồi mức phạt) nhờ khai gian? C (gói tốt nhất) kỳ vọng 0; E (vòng rắn) thường > 0."""
    found = {"C": 0, "E": 0, "students": 0}

    def utility(w: World, p: Participant, held: list[tuple[str, str]]) -> tuple[tuple[int, ...], int]:
        got = {c for c, _ in held}
        slots = [sl for _, s in held for sl in w.by_id[s]["schedule"]]
        return tuple(int(wc["courseId"] in got) for wc in p["courses"]), -penalty_of(slots, p["prefs"])

    for seed in range(seeds):
        rng = random.Random(f"small|{seed}")
        w = gen_world(rng, 6, 0.6, m=4)
        lot = lottery_order(w.inp["participants"], w.inp["seed"], "none")
        for idx, o in enumerate(lot):
            truth = o["participant"]
            found["students"] += 1
            for name in ("C", "E"):
                honest = (bundles(w, lot)[0] if name == "C" else snake(w, [x["participant"] for x in lot]))[
                    truth["studentId"]
                ]
                best = utility(w, truth, honest)
                for perm in permutations(truth["courses"]):
                    if list(perm) == truth["courses"]:
                        continue
                    lie: Participant = {**truth, "courses": list(perm)}
                    order = [*lot[:idx], {**o, "participant": lie}, *lot[idx + 1 :]]
                    got = (bundles(w, order)[0] if name == "C" else snake(w, [x["participant"] for x in order]))[
                        truth["studentId"]
                    ]
                    if utility(w, truth, got) > best:
                        found[name] += 1
                        break
    return found


def timing(n: int) -> float:
    rng = random.Random(f"timing|{n}")
    w = gen_world(rng, n, 0.9)
    t = time.perf_counter()
    allocate_in_order(lottery_order(w.inp["participants"], w.inp["seed"], "none"), w.inp)
    return time.perf_counter() - t


def fmt(values: list[float], digits: int = 1) -> str:
    if len(values) == 1:
        return f"{values[0]:.{digits}f}"
    return f"{statistics.mean(values):.{digits}f} ± {statistics.stdev(values):.{digits}f}"


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")  # type: ignore[attr-defined]
    ap = argparse.ArgumentParser()
    ap.add_argument("--seeds", type=int, default=30)
    ap.add_argument("--big", action="store_true", help="đo thêm thời gian 25.000 SV (C, 1 lần)")
    ap.add_argument("--out", default="../docs/thuc-nghiem-phan-bo.md")
    args = ap.parse_args()
    lines = [
        "# Thực nghiệm phân bổ nguyện vọng (Giai đoạn 12)",
        "",
        f"> Sinh tự động bởi `uv run --directory backend python -m app.scripts.allocation_experiment --seeds {args.seeds}"
        f"{' --big' if args.big else ''}` — tất định theo hạt giống (chạy lại ra đúng số này).",
        "",
        "**Giả định:** 14 học phần, độ đông lệch Zipf (s = 1,1); mỗi SV muốn 3–6 học phần; 2–4 lớp/học phần, mỗi lớp 1 buổi 3 tiết/tuần"
        ' (thứ 2–7, ngẫu nhiên → có trùng lịch); sĩ số = độ khan × nhu cầu ÷ số lớp; 30% học phần SV ghim 1–2 lớp; 20% SV "mạng chậm";'
        " không tiên quyết, không lớp cố định, tối đa 25 TC. Chỉ số = trung bình ± độ lệch chuẩn qua các hạt giống.",
        "",
        "**Cơ chế:** A = FCFS mạng lệch (nhóm mạng chậm thường đến sau) + bấm TỪNG lớp · A' = FCFS thứ tự ngẫu nhiên + từng lớp ·"
        " B = bốc thăm + từng lớp (cùng thứ tự với C) · **C = bốc thăm + gói lớp tốt nhất (hệ thống)** · D = C + ưu tiên khóa cũ ·"
        " E = vòng rắn (mỗi vòng 1 học phần, đảo chiều).",
        "",
        "**Chỉ số:** NV1 = % được học phần ưu tiên 1 · TC = % tín chỉ nhận / xin (trung bình) · Đủ = % nhận đủ · Rỗng = số SV không"
        " nhận gì · Gini / Jain trên xᵢ = TC nhận/TC xin (Jain, Chiu & Hawe 1984) · Vi phạm = % SV còn lớp muốn và xếp vừa mà người"
        " ĐẾN SAU mình lại được · Đổi = % cặp cùng học phần đổi lớp được làm CẢ HAI bớt phạt TKB (mẫu ≤ 2.000 cặp).",
        "",
    ]
    for n, scarcity, seeds in ((300, 0.8, args.seeds), (300, 1.0, args.seeds), (2000, 0.9, max(3, args.seeds // 6))):
        rows: dict[str, dict[str, list[float]]] = {m: {} for m in MECHS}
        for seed in range(seeds):
            for mech, vals in run_seed(seed, n, scarcity).items():
                for k, v in vals.items():
                    rows[mech].setdefault(k, []).append(v)
            print(f"  N={n} khan={scarcity} hạt giống {seed + 1}/{seeds}", flush=True)
        lines += [
            f"## {n} SV · độ khan {scarcity:g} × nhu cầu · {seeds} hạt giống",
            "",
            "| Cơ chế | NV1 % | TC % | Đủ % | Rỗng | Gini | Jain | Vi phạm % | Đổi % | Đủ: mạng chậm / thường % | Đủ năm cuối % | Thời gian (s) |",
            "|---|---|---|---|---|---|---|---|---|---|---|---|",
        ]
        for m in MECHS:
            r = rows[m]
            lines.append(
                f"| {m} | {fmt(r['first'])} | {fmt(r['ratio'])} | {fmt(r['full'])} | {fmt(r['empty'])} | {fmt(r['gini'], 3)} |"
                f" {fmt(r['jain'], 3)} | {fmt(r['violations'])} | {fmt(r['swaps'])} | {fmt(r['full_slow'])} / {fmt(r['full_normal'])} |"
                f" {fmt(r['full_senior'])} | {fmt(r['seconds'], 3)} |"
            )
        if "ties" in rows["C"]:
            lines += [
                "",
                f"C: SV có phương án hòa {fmt(rows['C']['ties'])} · bị cắt tìm kiếm {fmt(rows['C']['truncated'])}.",
                "",
            ]
    manip = small_manipulation(max(20, args.seeds))
    lines += [
        "## Khai gian trên bài nhỏ (6 SV, 4 học phần, lớp khan; thứ tự lượt cố định)",
        "",
        f"Đã thử MỌI hoán vị thứ tự khai báo của {manip['students']} lượt SV: **C (gói tốt nhất) — {manip['C']} SV có lợi khi khai gian**"
        f" · E (vòng rắn) — {manip['E']} SV có lợi khi khai gian.",
        "",
        "## Thời gian phân bổ (C, 1 lần, độ khan 0,9)",
        "",
    ]
    for n in (300, 2000, *((25_000,) if args.big else ())):
        lines.append(f"- {n:,} SV: {timing(n):.2f} s".replace(",", "."))
    out = Path(args.out)
    out.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"→ {out.resolve()}")


if __name__ == "__main__":
    main()
