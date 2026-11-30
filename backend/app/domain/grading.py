"""Quy đổi điểm theo học chế tín chỉ — bản Python của `src/lib/grading.ts` (Thông tư 08/2021/TT-BGDĐT).

⚠ Làm tròn theo `Math.round` của JS (nửa lên), KHÔNG dùng `round()` của Python (làm tròn kiểu ngân hàng).
"""

from typing import NotRequired, TypedDict

from app.domain.js import EPSILON, js_round


class GradeRow(TypedDict):
    min: float
    letter: str
    gpa4: float


GRADE_SCALE: tuple[GradeRow, ...] = (
    {"min": 8.5, "letter": "A", "gpa4": 4.0},
    {"min": 8.0, "letter": "B+", "gpa4": 3.5},
    {"min": 7.0, "letter": "B", "gpa4": 3.0},
    {"min": 6.5, "letter": "C+", "gpa4": 2.5},
    {"min": 5.5, "letter": "C", "gpa4": 2.0},
    {"min": 5.0, "letter": "D+", "gpa4": 1.5},
    {"min": 4.0, "letter": "D", "gpa4": 1.0},
    {"min": 0, "letter": "F", "gpa4": 0},
)


class ScoreWeights(TypedDict):
    attendance: float
    midterm: float
    final: float


class ScoreParts(TypedDict):
    attendance: float | None
    midterm: float | None
    final: float | None


class LetterGrade(TypedDict):
    letter: str
    gpa4: float


class GradeForGpa(TypedDict):
    courseId: str
    credits: float
    finalScore: float | None
    code: NotRequired[str]


class Average(TypedDict):
    gpa10: float
    gpa4: float
    credits: float


DEFAULT_WEIGHTS: ScoreWeights = {"attendance": 10, "midterm": 30, "final": 60}


def round1(value: float) -> float:
    """Làm tròn 1 chữ số thập phân, tránh lỗi số thực (7.25 → 7.3)."""
    return js_round((value + EPSILON) * 10) / 10


def _round2(x: float) -> float:
    return js_round((x + EPSILON) * 100) / 100


def compute_final_score(parts: ScoreParts, weights: ScoreWeights = DEFAULT_WEIGHTS) -> float | None:
    """`computeFinalScore`: tổng (điểm thành phần × trọng số %), làm tròn 1 chữ số. Thiếu thành phần → None."""
    a, m, f = parts["attendance"], parts["midterm"], parts["final"]
    if a is None or m is None or f is None:
        return None
    return round1((a * weights["attendance"] + m * weights["midterm"] + f * weights["final"]) / 100)


def to_letter_grade(score: float) -> LetterGrade:
    row = next((r for r in GRADE_SCALE if score >= r["min"]), GRADE_SCALE[-1])
    return {"letter": row["letter"], "gpa4": row["gpa4"]}


def is_passed(score: float | None) -> bool:
    """Đạt học phần khi điểm tổng kết ≥ 4.0 (điểm D)."""
    return isinstance(score, int | float) and not isinstance(score, bool) and score >= 4


def weighted_average(rows: list[GradeForGpa]) -> Average | None:
    """`weightedAverage`: trung bình trọng số tín chỉ (hệ 10, hệ 4), làm tròn 2 chữ số; bỏ học phần chưa có điểm."""
    scored = [r for r in rows if r["finalScore"] is not None]
    credits: float = 0
    for r in scored:
        credits += r["credits"]
    if credits == 0:
        return None
    # cộng dồn ĐÚNG thứ tự như reduce của JS (phép cộng số thực phụ thuộc thứ tự)
    sum10: float = 0
    sum4: float = 0
    for r in scored:
        score = r["finalScore"]
        assert score is not None
        sum10 += score * r["credits"]
    for r in scored:
        score = r["finalScore"]
        assert score is not None
        sum4 += to_letter_grade(score)["gpa4"] * r["credits"]
    return {"gpa10": _round2(sum10 / credits), "gpa4": _round2(sum4 / credits), "credits": credits}


def cumulative_average(rows: list[GradeForGpa]) -> Average | None:
    """`cumulativeAverage`: mỗi học phần lấy LẦN ĐIỂM CAO NHẤT, chỉ tính học phần ĐẠT."""
    best: dict[str, GradeForGpa] = {}
    for r in rows:
        score = r["finalScore"]
        if score is None:
            continue
        cur = best.get(r["courseId"])
        if cur is None or score > (cur["finalScore"] or 0):
            best[r["courseId"]] = r
    return weighted_average([r for r in best.values() if is_passed(r["finalScore"])])


def academic_rank(gpa4: float) -> str:
    """Xếp loại học lực theo điểm trung bình hệ 4."""
    if gpa4 >= 3.6:
        return "Xuất sắc"
    if gpa4 >= 3.2:
        return "Giỏi"
    if gpa4 >= 2.5:
        return "Khá"
    if gpa4 >= 2.0:
        return "Trung bình"
    if gpa4 >= 1.0:
        return "Yếu"
    return "Kém"
