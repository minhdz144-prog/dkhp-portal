"""KIỂM THỬ ĐỐI CHIẾU TS ↔ PYTHON (Red Team R1).

Mỗi tệp `tests/fixtures/parity/*.json` do `scripts/export-rule-fixtures.ts` sinh từ CHÍNH code TS
(đầu vào ngẫu nhiên có hạt giống + đầu ra của TS). Test chạy bản Python trên cùng đầu vào và đòi kết quả GIỐNG HỆT.
Sửa luật ở một phía mà quên phía kia → đỏ. Sinh lại: `npm run parity`.
"""

import json
import math
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, cast

import pytest

from app.domain.constants import area_of_path, is_role, safe_redirect_path, semester_index_of, term_label_of
from app.domain.csv_export import CsvCell, csv_cell, safe_file_name, to_csv
from app.domain.datetime_vn import (
    format_date_vn,
    format_datetime_vn,
    format_long_date_vn,
    parse_date_vn,
    parse_datetime_vn,
    to_date_input_vn,
    to_datetime_input_vn,
)
from app.domain.grading import (
    GradeForGpa,
    ScoreParts,
    ScoreWeights,
    academic_rank,
    compute_final_score,
    cumulative_average,
    is_passed,
    round1,
    to_letter_grade,
    weighted_average,
)
from app.domain.ics import build_timetable_ics, escape_ics_text, fold_ics_line, session_date
from app.domain.prerequisite_graph import find_prerequisite_cycle
from app.domain.text import escape_html, html_to_plain_text, plain_text_to_html, slugify
from app.rules import (
    PeriodInfo,
    RegistrationContext,
    StudentInfo,
    build_best_scores,
    check_cancel_allowed,
    check_cancel_window,
    check_prerequisites,
    credit_status,
    evaluate_registration,
    format_date_time_vn,
    format_overlap_periods,
    format_weeks,
    is_student_eligible,
    pick_open_period,
    seats_left,
    shared_weeks,
    slots_conflict,
)

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures" / "parity"


def load(name: str) -> list[dict[str, Any]]:
    return json.loads((FIXTURES / f"{name}.json").read_text(encoding="utf-8"))


def cases(name: str) -> Any:
    data = load(name)
    return pytest.mark.parametrize("case", data, ids=[f"{name}-{i}" for i in range(len(data))])


def dt(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00")).astimezone(UTC)


def iso(d: datetime) -> str:
    return d.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%S.") + f"{d.microsecond // 1000:03d}Z"


# ---------------------------------------------------------------- luật 2–6


@cases("evaluate_registration")
def test_evaluate_registration(case: dict[str, Any]) -> None:
    inp = case["input"]
    ctx = cast(
        RegistrationContext,
        {
            "section": inp["section"],
            "prerequisites": inp["prerequisites"],
            "scores": build_best_scores(inp["grades"]),
            "enrolled": inp["enrolled"],
            "limits": inp["limits"],
            "seatHeld": inp["seatHeld"],
        },
    )
    assert evaluate_registration(ctx) == case["output"]


@cases("prerequisites")
def test_prerequisites(case: dict[str, Any]) -> None:
    best = build_best_scores(case["input"]["grades"])
    assert best == case["output"]["best"]
    assert list(best) == list(case["output"]["best"])  # cùng thứ tự chèn (Map của JS)
    assert check_prerequisites(case["input"]["requirements"], best) == case["output"]["result"]


@cases("slots")
def test_slots(case: dict[str, Any]) -> None:
    a, b = case["input"]["a"], case["input"]["b"]
    out = case["output"]
    assert slots_conflict(a, b) == out["conflict"]
    assert shared_weeks(a, b) == out["shared"]
    assert format_overlap_periods(a, b) == out["overlap"]
    assert format_weeks(shared_weeks(a, b)) == out["weeks"]


@cases("credit_status")
def test_credit_status(case: dict[str, Any]) -> None:
    assert credit_status(case["input"]["total"], case["input"]["limits"]) == case["output"]


@cases("seats_left")
def test_seats_left(case: dict[str, Any]) -> None:
    assert seats_left(case["input"]) == case["output"]


# ---------------------------------------------------------------- luật 1


def _period(p: dict[str, Any]) -> PeriodInfo:
    return cast(
        PeriodInfo,
        {
            **p,
            "openAt": dt(p["openAt"]),
            "closeAt": dt(p["closeAt"]),
            "cancelDeadline": dt(p["cancelDeadline"]) if p["cancelDeadline"] else None,
        },
    )


@cases("periods")
def test_periods(case: dict[str, Any]) -> None:
    periods = [_period(p) for p in case["input"]["periods"]]
    student = cast(StudentInfo, case["input"]["student"])
    now = dt(case["input"]["now"])
    out = case["output"]
    pick = pick_open_period(periods, student, now)
    got = {"ok": True, "periodId": pick["id"]} if "id" in pick else pick
    assert got == out["pick"]
    assert check_cancel_allowed(periods, student, now) == out["cancelAllowed"]
    assert [check_cancel_window(p, now) for p in periods] == out["cancelWindow"]
    assert [is_student_eligible(p, student) for p in periods] == out["eligible"]


# ---------------------------------------------------------------- điểm


@cases("final_score")
def test_final_score(case: dict[str, Any]) -> None:
    score = compute_final_score(cast(ScoreParts, case["input"]["parts"]), cast(ScoreWeights, case["input"]["weights"]))
    out = case["output"]
    assert score == out["score"]
    assert (None if score is None else to_letter_grade(score)) == out["letter"]
    assert is_passed(score) == out["passed"]


@cases("round1")
def test_round1(case: dict[str, Any]) -> None:
    assert round1(case["input"]) == case["output"]


@cases("averages")
def test_averages(case: dict[str, Any]) -> None:
    rows = cast(list[GradeForGpa], case["input"])
    cumulative = cumulative_average(rows)
    assert weighted_average(rows) == case["output"]["weighted"]
    assert cumulative == case["output"]["cumulative"]
    assert (academic_rank(cumulative["gpa4"]) if cumulative else None) == case["output"]["rank"]


@cases("letters")
def test_letters(case: dict[str, Any]) -> None:
    assert to_letter_grade(case["input"]) == case["output"]["letter"]
    assert academic_rank(case["input"] / 2.5) == case["output"]["rank"]


# ---------------------------------------------------------------- ngày giờ VN


@cases("datetimes")
def test_datetimes(case: dict[str, Any]) -> None:
    d = dt(case["input"])
    out = case["output"]
    assert to_date_input_vn(d) == out["date"]
    assert to_datetime_input_vn(d) == out["dateTime"]
    assert format_date_vn(d) == out["fDate"]
    assert format_datetime_vn(d) == out["fDateTime"]
    assert format_long_date_vn(d) == out["long"]
    assert format_date_time_vn(d) == out["rule"]  # bản trong rules/types.ts dùng Intl vi-VN


@cases("parse_dates")
def test_parse_dates(case: dict[str, Any]) -> None:
    inp, out = case["input"], case["output"]
    assert iso(parse_date_vn(inp["date"])) == out["start"]
    assert iso(parse_date_vn(inp["date"], end_of_day=True)) == out["end"]
    assert iso(parse_datetime_vn(inp["dateTime"])) == out["dateTime"]


# ---------------------------------------------------------------- đồ thị tiên quyết


@cases("prerequisite_cycle")
def test_prerequisite_cycle(case: dict[str, Any]) -> None:
    inp = case["input"]
    graph = {k: v for k, v in inp["graph"]}
    assert find_prerequisite_cycle(graph, inp["course"], inp["next"]) == case["output"]


# ---------------------------------------------------------------- CSV


def _cell(spec: Any) -> CsvCell:
    if isinstance(spec, dict):
        special = cast(dict[str, str], spec)["special"]
        return {"NaN": math.nan, "Infinity": math.inf, "-Infinity": -math.inf, "undefined": None, "-0": -0.0}[special]
    return spec


@cases("csv_cell")
def test_csv_cell(case: dict[str, Any]) -> None:
    assert csv_cell(_cell(case["input"])) == case["output"]


@cases("csv_table")
def test_csv_table(case: dict[str, Any]) -> None:
    assert to_csv([[_cell(c) for c in row] for row in case["input"]]) == case["output"]


@cases("safe_file_name")
def test_safe_file_name(case: dict[str, Any]) -> None:
    assert safe_file_name(case["input"]) == case["output"]


# ---------------------------------------------------------------- văn bản


@cases("texts")
def test_texts(case: dict[str, Any]) -> None:
    text, out = case["input"], case["output"]
    html = plain_text_to_html(text)
    assert escape_html(text) == out["escaped"]
    assert html == out["html"]
    assert html_to_plain_text(html) == out["back"]
    assert slugify(text) == out["slug"]


@cases("slugify")
def test_slugify(case: dict[str, Any]) -> None:
    assert slugify(case["input"]) == case["output"]


# ---------------------------------------------------------------- lịch .ics


@cases("ics_build")
def test_ics_build(case: dict[str, Any]) -> None:
    inp = dict(case["input"])
    inp["now"] = dt(inp["now"])
    assert build_timetable_ics(cast(Any, inp)) == case["output"]


@cases("ics_lines")
def test_ics_lines(case: dict[str, Any]) -> None:
    assert fold_ics_line(f"SUMMARY:{case['input']}") == case["output"]["fold"]
    assert escape_ics_text(case["input"]) == case["output"]["escaped"]


@cases("ics_session_date")
def test_ics_session_date(case: dict[str, Any]) -> None:
    inp = case["input"]
    assert session_date(dt(inp["start"]), inp["week"], inp["day"]) == case["output"]


# ---------------------------------------------------------------- học kỳ, vai trò


@cases("semester_index")
def test_semester_index(case: dict[str, Any]) -> None:
    inp = case["input"]
    assert semester_index_of(inp["cohort"], inp["academicYear"], inp["term"]) == case["output"]["index"]
    assert term_label_of(inp["cohort"], inp["index"]) == case["output"]["label"]


@cases("roles")
def test_roles(case: dict[str, Any]) -> None:
    inp = case["input"]
    assert area_of_path(inp["path"]) == case["output"]["area"]
    assert safe_redirect_path(inp["path"] or None, inp["role"]) == case["output"]["redirect"]
    assert is_role(inp["role"]) == case["output"]["isRole"]


# ---------------------------------------------------------------- sắp tên tiếng Việt (ICU "vi")


@cases("vi_sort")
def test_vi_sort_matches_icu(case: dict[str, Any]) -> None:
    from app.domain.vi_collation import roster_sort_key

    assert sorted(case["input"], key=roster_sort_key) == case["output"]


# ---------------------------------------------------------------- Gđ 12: chấm TKB + giá trị tối ưu của xếp TKB


@cases("timetable_score")
def test_timetable_score(case: dict[str, Any]) -> None:
    """Port 1:1 `scoreTimetable` — từng trường, từng chữ của `reasons`."""
    from app.allocation.timetable_score import score_timetable

    assert score_timetable(case["input"]["slots"], case["input"]["prefs"]) == case["output"]


@cases("schedule_optimum")
def test_schedule_optimum(case: dict[str, Any]) -> None:
    """Mức phạt TỐI ƯU: Python `best_sections` (nhánh-và-cận theo thứ tự nguyện vọng)
    = TS `buildSchedules` (MRV, top-1)."""
    from app.allocation.bundle import best_sections

    inp = case["input"]
    fixed_slots = [s for f in inp["fixed"] for s in f["schedule"]]
    domains = [
        [
            s
            for s in c["sections"]
            if not s["full"] and not any(slots_conflict(a, b) for a in s["schedule"] for b in fixed_slots)
        ]
        for c in inp["courses"]
    ]
    remaining = {s["id"]: 1 for c in inp["courses"] for s in c["sections"]}
    got = best_sections(domains, fixed_slots, inp["prefs"], remaining, node_limit=1_000_000)
    assert not got["truncated"]
    assert (got["penalty"] if got["sectionIds"] is not None else None) == case["output"]["penalty"]
