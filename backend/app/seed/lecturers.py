"""Phân giảng viên cho lớp học phần của seed (16/11, Minh duyệt): KHÔNG để 1 GV dạy 2 lớp trùng giờ.

Seed TS gốc chia GV xoay vòng `lecturers[i % n]` và chỉ kiểm trùng PHÒNG → 4 cặp lớp trùng giờ GV (lộ ra ở Lịch dạy,
gồm cả GV demo `gv001`), trong khi màn PĐT chặn đúng trường hợp này khi tạo/sửa lớp.
- GIỮ cách xoay vòng; lớp nào trùng giờ với lớp mà GV đó đã nhận → chuyển sang GV KẾ TIẾP (theo vòng) đang rảnh.
- Duyệt theo MÃ LỚP (thứ tự của mọi danh sách) → lớp đứng trước giữ GV, lớp đứng sau mới chuyển: lớp đầu danh sách
  của GV demo (CS3901-01 — E2E, video "Nhập điểm", golden "lớp của mình" đều mở lớp đầu tiên) không đổi.
- So bằng CHÍNH `slots_conflict` của luật 3 (cùng hàm màn PĐT dùng để chặn trùng giờ GV/phòng).
- Không gọi bộ sinh số ngẫu nhiên → các bước sau của seed (đăng ký sẵn…) giữ nguyên chuỗi số, dữ liệu khác không đổi.
"""

from collections.abc import Iterable, Mapping, Sequence
from typing import Any

from app.rules import slots_conflict


def _clash(a: Mapping[str, Any], b: Mapping[str, Any]) -> bool:
    return any(slots_conflict(x, y) for x in a["schedule"] for y in b["schedule"])


def assign_lecturers[T](sections: Sequence[Mapping[str, Any]], lecturer_ids: Sequence[T]) -> list[T]:
    """GV cho từng lớp (cùng thứ tự `sections`): lớp thứ i ưu tiên GV `i % n`, trùng giờ thì thử GV kế tiếp."""
    n = len(lecturer_ids)
    taken: list[list[Mapping[str, Any]]] = [[] for _ in range(n)]
    chosen: dict[int, T] = {}
    for i in sorted(range(len(sections)), key=lambda i: sections[i]["code"]):
        section = sections[i]
        for step in range(n):
            k = (i + step) % n
            if not any(_clash(section, other) for other in taken[k]):
                taken[k].append(section)
                chosen[i] = lecturer_ids[k]
                break
        else:
            raise RuntimeError(f"Không còn giảng viên rảnh giờ cho lớp {section.get('code')}")
    return [chosen[i] for i in range(len(sections))]


def lecturer_conflicts(sections: Iterable[Mapping[str, Any]]) -> list[str]:
    """Các cặp lớp cùng GV trùng giờ (bất biến của seed + pytest). Rỗng = hợp lệ."""
    by_lecturer: dict[Any, list[Mapping[str, Any]]] = {}
    problems: list[str] = []
    for section in sections:
        mine = by_lecturer.setdefault(section["lecturerId"], [])
        problems.extend(f"Trùng giờ giảng viên: {o['code']} và {section['code']}" for o in mine if _clash(o, section))
        mine.append(section)
    return problems
