"""Đồ thị học phần tiên quyết — bản Python của `src/lib/prerequisite-graph.ts`.

Cạnh A → B nghĩa là "A cần B". Có chu trình → không sinh viên nào đăng ký được → chặn khi PĐT lưu học phần.
"""

from collections.abc import Mapping, Sequence


def find_prerequisite_cycle(
    graph: Mapping[str, Sequence[str]], course_id: str, new_prerequisites: Sequence[str]
) -> list[str] | None:
    """`findPrerequisiteCycle`: đặt tiên quyết của `course_id` thành `new_prerequisites` có tạo chu trình không?

    Trả đường đi của chu trình (để hiển thị) hoặc None. DFS bằng ngăn xếp tường minh, O(V + E) — giữ ĐÚNG thứ tự
    duyệt như bản TS (để đường đi báo ra giống hệt).
    """
    if course_id in new_prerequisites:
        return [course_id, course_id]

    edges: dict[str, Sequence[str]] = dict(graph)
    edges[course_id] = new_prerequisites

    visited: set[str] = set()
    for start in new_prerequisites:
        stack: list[tuple[str, list[str]]] = [(start, [course_id, start])]
        while stack:
            node, path = stack.pop()
            if node == course_id:
                return path
            if node in visited:
                continue
            visited.add(node)
            for nxt in edges.get(node, ()):
                stack.append((nxt, [*path, nxt]))
    return None
