/**
 * Đồ thị học phần tiên quyết: cạnh A → B nghĩa là "A cần B".
 * Nếu có chu trình (A cần B, B cần A…) thì không sinh viên nào đăng ký được các học phần đó
 * → phải chặn khi Phòng Đào tạo lưu học phần. Hàm thuần, test ở tests/unit/prerequisite-graph.test.ts.
 */
export type PrerequisiteGraph = Map<string, string[]>;

/**
 * Đặt tiên quyết của `courseId` thành `newPrerequisites` có tạo chu trình không?
 * Trả về đường đi của chu trình (để hiển thị), hoặc null nếu hợp lệ.
 * Độ phức tạp O(V + E) — duyệt DFS từ các tiên quyết mới, tìm đường quay về `courseId`.
 */
export function findPrerequisiteCycle(
  graph: PrerequisiteGraph,
  courseId: string,
  newPrerequisites: string[],
): string[] | null {
  if (newPrerequisites.includes(courseId)) return [courseId, courseId];

  const edges = new Map(graph);
  edges.set(courseId, newPrerequisites);

  const visited = new Set<string>();
  // DFS dùng ngăn xếp tường minh (không đệ quy → không tràn stack với đồ thị lớn)
  for (const start of newPrerequisites) {
    const stack: { node: string; path: string[] }[] = [{ node: start, path: [courseId, start] }];
    while (stack.length > 0) {
      const { node, path } = stack.pop()!;
      if (node === courseId) return path;
      if (visited.has(node)) continue;
      visited.add(node);
      for (const next of edges.get(node) ?? []) stack.push({ node: next, path: [...path, next] });
    }
  }
  return null;
}
