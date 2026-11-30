"""Phân bổ tuần tự: thống kê, mã kết quả (chỉ id/mã — không câu chữ), chạy thử Monte Carlo (không dữ liệu từng SV)."""

import copy
import json
from typing import Any

from app.allocation.lottery import ALGORITHM_VERSION, lottery_order
from app.allocation.mechanism import allocate, allocate_in_order, demand_report, result_digest
from app.allocation.types import AllocationInput

from .market import gen_market, hex_of


def market() -> AllocationInput:
    return gen_market(11, students=(6, 6), courses=(4, 4), sections=(2, 3), capacity=(1, 2))


def test_allocate_uses_lottery_order_and_reports_positions() -> None:
    inp = market()
    out = allocate(inp)
    order = lottery_order(inp["participants"], inp["seed"], inp["priority"])
    assert [r["studentId"] for r in out["results"]] == [o["participant"]["studentId"] for o in order]
    assert [r["position"] for r in out["results"]] == list(range(1, len(order) + 1))
    assert [r["token"] for r in out["results"]] == [o["token"] for o in order]
    st = out["stats"]
    assert st["participants"] == len(inp["participants"])
    assert st["picks"] == sum(len(r["picks"]) for r in out["results"])
    assert sum(st["unassignedByCode"].values()) == sum(len(r["unassigned"]) for r in out["results"])
    assert st["truncated"] == 0
    # chỗ còn sau phân bổ = chỗ ban đầu − số lượt được chia
    for sid, n in inp["remaining"].items():
        taken = sum(1 for r in out["results"] for pk in r["picks"] if pk["sectionId"] == sid)
        assert out["remaining"][sid] == n - taken


def test_input_is_not_mutated() -> None:
    inp = market()
    before = copy.deepcopy(inp)
    allocate(inp)
    assert inp == before


def test_result_digest_covers_ids_codes_positions_only() -> None:
    inp = market()
    out = allocate(inp)
    digest = out["digest"]
    assert digest == result_digest(out["results"]) and len(digest) == 64
    # đổi CÂU thông báo (vd. sửa chữ của luật 2 sau này) → mã kết quả KHÔNG đổi (kiểm toán lần chạy cũ vẫn khớp)
    reworded = copy.deepcopy(out["results"])
    for r in reworded:
        for u in r["unassigned"]:
            u["message"] = "Câu chữ mới hoàn toàn khác"
        r["penalty"] += 7  # số dẫn xuất (phạt, chỗ còn tại lượt) cũng không thuộc mã kết quả
        r["seatsAtTurn"] = {}
    assert result_digest(reworded) == digest
    # đổi 1 lớp được chia / 1 lý do / thứ tự → mã kết quả đổi
    moved = copy.deepcopy(out["results"])
    target = next(r for r in moved if r["picks"])
    target["picks"][0]["sectionId"] = "x"
    assert result_digest(moved) != digest
    swapped = copy.deepcopy(out["results"])
    swapped[0]["position"], swapped[1]["position"] = swapped[1]["position"], swapped[0]["position"]
    assert result_digest(swapped) != digest
    assert ALGORITHM_VERSION in json.dumps(ALGORITHM_VERSION)


def test_prerequisite_message_kept_for_display_but_not_hashed() -> None:
    inp = gen_market(4, students=(3, 3), courses=(3, 3))
    for c in inp["courses"]:
        c["prerequisites"] = [{"courseId": "p0", "code": "PRE0", "name": "Tiên quyết", "minScore": 4}]
    for p in inp["participants"]:
        p["scores"] = {}
    out = allocate(inp)
    messages = [
        u.get("message", "") for r in out["results"] for u in r["unassigned"] if u["code"] == "PREREQUISITE_NOT_MET"
    ]
    assert messages and all("PRE0" in m for m in messages)


def test_demand_report_has_no_per_student_data_and_counts_runs() -> None:
    inp = market()
    seeds = [hex_of(f"dry{i}", 64) for i in range(5)]
    rep = demand_report(inp, seeds)
    assert rep["requested"] == 5 and rep["runs"] == 5 and rep["participants"] == len(inp["participants"])
    dumped = json.dumps(rep)
    for p in inp["participants"]:
        assert p["studentId"] not in dumped and p["receipt"] not in dumped
    for o in lottery_order(inp["participants"], seeds[0], inp["priority"]):
        assert o["token"] not in dumped

    def keys(x: Any) -> set[str]:
        if isinstance(x, dict):
            return set(x) | {k for v in x.values() for k in keys(v)}
        if isinstance(x, list):
            return {k for v in x for k in keys(v)}
        return set()

    assert not ({"studentId", "studentCode", "token", "receipt", "position"} & keys(rep))
    wanted = {c["courseId"]: c["wanted"] for c in rep["courses"]}
    for p in inp["participants"]:
        for w in p["courses"]:
            assert wanted[w["courseId"]] >= 1
    for c in rep["courses"]:
        assert c["received"]["min"] <= c["received"]["avg"] <= c["received"]["max"] <= c["wanted"]


def test_demand_report_stops_early_when_asked() -> None:
    inp = market()
    calls = {"n": 0}

    def stop() -> bool:
        calls["n"] += 1
        return calls["n"] >= 2  # cho chạy 2 lần rồi hết giờ

    rep = demand_report(inp, [hex_of(f"s{i}", 64) for i in range(10)], should_stop=stop)
    assert rep["requested"] == 10 and rep["runs"] == 2


def test_allocate_in_order_respects_given_order() -> None:
    inp = market()
    order = lottery_order(inp["participants"], inp["seed"], inp["priority"])
    reversed_order = list(reversed(order))
    out = allocate_in_order(reversed_order, inp)
    assert [r["studentId"] for r in out["results"]] == [o["participant"]["studentId"] for o in reversed_order]
