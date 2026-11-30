"""LUẬT 2 — Học phần tiên quyết phải ĐẠT: điểm tổng kết CAO NHẤT (qua các lần học) ≥ `minScore`.

Chưa có điểm (đang học, chưa nhập điểm) = chưa đạt. (Bản TS: `prerequisites.ts`.)
"""

from collections.abc import Iterable, Sequence
from typing import TypedDict

from app.domain.js import js_str
from app.rules.types import RuleResult, pass_, violate


class PrerequisiteRequirement(TypedDict):
    courseId: str
    code: str
    name: str
    minScore: float


class GradeScore(TypedDict):
    courseId: str
    finalScore: float | None


type BestScores = dict[str, float]
"""courseId → điểm tổng kết CAO NHẤT (học lại / cải thiện lấy lần tốt nhất)."""


def build_best_scores(grades: Iterable[GradeScore]) -> BestScores:
    best: BestScores = {}
    for g in grades:
        score = g["finalScore"]
        if score is None:
            continue
        current = best.get(g["courseId"])
        if current is None or score > current:
            best[g["courseId"]] = score
    return best


def check_prerequisites(requirements: Sequence[PrerequisiteRequirement], scores: BestScores) -> RuleResult:
    missing = [r for r in requirements if (s := scores.get(r["courseId"])) is None or s < r["minScore"]]
    if not missing:
        return pass_()

    def describe(r: PrerequisiteRequirement) -> str:
        score = scores.get(r["courseId"])
        status = "chưa có điểm" if score is None else f"điểm {js_str(score)}"
        return f"{r['code']} {r['name']} (cần ≥ {js_str(r['minScore'])}, {status})"

    detail = "; ".join(describe(r) for r in missing)
    return violate("PREREQUISITE_NOT_MET", f"Chưa đạt học phần tiên quyết: {detail}.")
