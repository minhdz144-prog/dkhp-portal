"""PHÂN BỔ TUẦN TỰ THEO LƯỢT — độc tài tuần tự ngẫu nhiên có nhóm ưu tiên (claude-02 mục 5) + mã kết quả + chạy thử.

Mỗi SV đến lượt nhận gói lớp TỐT NHẤT theo sở thích của CHÍNH mình trong số lớp còn chỗ TẠI LƯỢT
(`best_bundle`), rồi trừ chỗ. Tính chất (chứng minh trên bài nhỏ ở `tests/allocation`, KÈM ĐIỀU KIỆN):
- khả thi; tối ưu từng SV tại lượt; tất định (hoán vị đầu vào / PYTHONHASHSEED → cùng mã kết quả);
- không lợi khi khai gian — khi thứ tự cố định và không đoán được từ nội dung nguyện vọng, không bị cắt tìm
  kiếm, "thế giới đóng" (không có kênh đăng ký trực tiếp song song);
- Pareto — khi sở thích chặt (hòa thì theo quy tắc phá hòa công bố).
Không hứa "tốt hơn đăng ký trực tiếp": FCFS với thứ tự đến ngẫu nhiên ≈ cơ chế này (Bichler et al. 2018) —
lợi ích thật là thứ tự công bằng thay cho tốc độ mạng, tối ưu CẢ GÓI, bỏ cao điểm tải, kiểm chứng được.
"""

from collections.abc import Callable, Sequence

from app.allocation.bundle import DEFAULT_NODE_LIMIT, ConflictCache, best_bundle, build_market
from app.allocation.canonical import canonical_json, sha256_hex
from app.allocation.lottery import ALGORITHM_VERSION, LABEL, lottery_order
from app.allocation.types import (
    AllocationInput,
    AllocationOutput,
    AllocationStats,
    CourseDemand,
    DemandReport,
    Ordered,
    SectionFill,
    Spread,
    StudentResult,
)


def allocate_in_order(
    ordered: Sequence[Ordered],
    inp: AllocationInput,
    *,
    node_limit: int = DEFAULT_NODE_LIMIT,
    detect_ties: bool = True,
) -> AllocationOutput:
    """Phân bổ theo THỨ TỰ CHO SẴN (`ordered`); `inp` chỉ dùng phần thị trường
    (học phần, lớp, chỗ còn, tín chỉ tối đa)."""
    market = build_market(inp["courses"], inp["sections"], inp["maxCredits"])
    remaining = {sid: max(0, n) for sid, n in inp["remaining"].items()}
    cache: ConflictCache = {}
    results: list[StudentResult] = []
    for position, o in enumerate(ordered, start=1):
        p = o["participant"]
        b = best_bundle(p, market, remaining, node_limit=node_limit, detect_ties=detect_ties, conflict_cache=cache)
        for pk in b["picks"]:
            remaining[pk["sectionId"]] = remaining.get(pk["sectionId"], 0) - 1
        results.append(
            {
                "studentId": p["studentId"],
                "position": position,
                "tier": o["tier"],
                "token": o["token"],
                "picks": b["picks"],
                "unassigned": b["unassigned"],
                "seatsAtTurn": b["seatsAtTurn"],
                "penalty": b["penalty"],
                "explored": b["explored"],
                "truncated": b["truncated"],
                "tie": b["tie"],
            }
        )
    return {"results": results, "stats": _stats(results), "digest": result_digest(results), "remaining": remaining}


def allocate(
    inp: AllocationInput, *, node_limit: int = DEFAULT_NODE_LIMIT, detect_ties: bool = True
) -> AllocationOutput:
    """Phân bổ chính thức: thứ tự = bốc thăm (`inp.seed`, nhóm ưu tiên) → `allocate_in_order`."""
    ordered = lottery_order(inp["participants"], inp["seed"], inp["priority"])
    return allocate_in_order(ordered, inp, node_limit=node_limit, detect_ties=detect_ties)


def result_digest(results: Sequence[StudentResult]) -> str:
    """MÃ KẾT QUẢ: chỉ băm id / mã lý do / lượt / nhóm / mã lượt + phiên bản thuật toán — KHÔNG băm câu chữ tiếng
    Việt hay số dẫn xuất (phạt, chỗ còn tại lượt) → sửa câu thông báo của luật sau này không làm kiểm toán lần chạy
    cũ thành "lệch" (red team RT8)."""
    rows = [
        {
            "studentId": r["studentId"],
            "position": r["position"],
            "tier": r["tier"],
            "token": r["token"],
            "picks": [[pk["courseId"], pk["sectionId"]] for pk in r["picks"]],
            "unassigned": [[u["courseId"], u["code"]] for u in r["unassigned"]],
        }
        for r in sorted(results, key=lambda r: r["position"])
    ]
    return sha256_hex(f"{LABEL}/result|" + canonical_json({"algorithm": ALGORITHM_VERSION, "results": rows}))


def _stats(results: Sequence[StudentResult]) -> AllocationStats:
    by_code: dict[str, int] = {}
    for r in results:
        for u in r["unassigned"]:
            by_code[u["code"]] = by_code.get(u["code"], 0) + 1
    return {
        "participants": len(results),
        "picks": sum(len(r["picks"]) for r in results),
        "unassignedByCode": dict(sorted(by_code.items())),
        "truncated": sum(1 for r in results if r["truncated"]),
        "studentsWithTies": sum(1 for r in results if r["tie"] is True),
        "tieUnknown": sum(1 for r in results if r["tie"] is None),
        "explored": sum(r["explored"] for r in results),
    }


def _spread(values: Sequence[int]) -> Spread:
    if not values:
        return {"avg": 0.0, "min": 0, "max": 0}
    return {"avg": round(sum(values) / len(values), 2), "min": min(values), "max": max(values)}


def demand_report(
    inp: AllocationInput,
    seeds: Sequence[str],
    *,
    should_stop: Callable[[], bool] | None = None,
    node_limit: int = DEFAULT_NODE_LIMIT,
) -> DemandReport:
    """CHẠY THỬ (Monte Carlo): phân bổ với từng khóa ngẫu nhiên (KHÔNG lưu) → số tổng hợp theo học phần/lớp,
    KHÔNG dữ liệu từng SV. `should_stop` kiểm GIỮA các lần chạy (hết ngân sách thời gian → trả số lần đã chạy);
    luôn chạy ít nhất 1 lần."""
    market = build_market(inp["courses"], inp["sections"], inp["maxCredits"])
    wanted: dict[str, int] = {}
    for p in inp["participants"]:
        for cid in dict.fromkeys(w["courseId"] for w in p["courses"]):
            wanted[cid] = wanted.get(cid, 0) + 1
    course_ids = sorted(wanted)
    section_ids = [s["id"] for cid in course_ids for s in market["open"].get(cid, [])]
    received: dict[str, list[int]] = {cid: [] for cid in course_ids}
    filled: dict[str, list[int]] = {sid: [] for sid in section_ids}
    missing_runs: list[dict[tuple[str, str], int]] = []
    truncated: list[int] = []
    runs = 0
    for seed in seeds:
        if runs > 0 and should_stop is not None and should_stop():
            break
        out = allocate_in_order(
            lottery_order(inp["participants"], seed, inp["priority"]), inp, node_limit=node_limit, detect_ties=False
        )
        runs += 1
        got: dict[str, int] = {}
        taken: dict[str, int] = {}
        missing: dict[tuple[str, str], int] = {}
        for r in out["results"]:
            for pk in r["picks"]:
                got[pk["courseId"]] = got.get(pk["courseId"], 0) + 1
                taken[pk["sectionId"]] = taken.get(pk["sectionId"], 0) + 1
            for u in r["unassigned"]:
                key = (u["courseId"], u["code"])
                missing[key] = missing.get(key, 0) + 1
        for cid in course_ids:
            received[cid].append(got.get(cid, 0))
        for sid in section_ids:
            filled[sid].append(taken.get(sid, 0))
        missing_runs.append(missing)
        truncated.append(out["stats"]["truncated"])
    codes_by_course: dict[str, set[str]] = {}
    for missing in missing_runs:
        for cid, code in missing:
            codes_by_course.setdefault(cid, set()).add(code)
    courses: list[CourseDemand] = [
        {
            "courseId": cid,
            "wanted": wanted[cid],
            "seats": sum(max(0, inp["remaining"].get(s["id"], 0)) for s in market["open"].get(cid, [])),
            "received": _spread(received[cid]),
            "unassigned": {
                code: _spread([m.get((cid, code), 0) for m in missing_runs])
                for code in sorted(codes_by_course.get(cid, set()))
            },
        }
        for cid in course_ids
    ]
    sections: list[SectionFill] = [
        {"sectionId": sid, "seats": max(0, inp["remaining"].get(sid, 0)), "filled": _spread(filled[sid])}
        for sid in section_ids
    ]
    return {
        "requested": len(seeds),
        "runs": runs,
        "participants": len(inp["participants"]),
        "courses": courses,
        "sections": sections,
        "truncated": _spread(truncated),
    }
