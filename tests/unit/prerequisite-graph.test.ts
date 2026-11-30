import { describe, expect, it } from "vitest";
import { findPrerequisiteCycle, type PrerequisiteGraph } from "@/lib/prerequisite-graph";
import curriculum from "../../data/ntt/curriculum-7480103.json";

const graph = (entries: Record<string, string[]>): PrerequisiteGraph => new Map(Object.entries(entries));

describe("phát hiện chu trình học phần tiên quyết", () => {
  it("hợp lệ: chuỗi tuyến tính A → B → C", () => {
    expect(findPrerequisiteCycle(graph({ B: ["C"], C: [] }), "A", ["B"])).toBeNull();
  });

  it("vi phạm: tự làm tiên quyết của chính mình", () => {
    expect(findPrerequisiteCycle(graph({}), "A", ["A"])).toEqual(["A", "A"]);
  });

  it("vi phạm: chu trình trực tiếp A → B → A, trả về đường đi", () => {
    expect(findPrerequisiteCycle(graph({ B: ["A"] }), "A", ["B"])).toEqual(["A", "B", "A"]);
  });

  it("vi phạm: chu trình gián tiếp A → B → C → A", () => {
    expect(findPrerequisiteCycle(graph({ B: ["C"], C: ["A"] }), "A", ["B"])).toEqual(["A", "B", "C", "A"]);
  });

  it("biên: hình thoi (2 nhánh cùng về 1 nút) KHÔNG phải chu trình", () => {
    expect(findPrerequisiteCycle(graph({ B: ["D"], C: ["D"], D: [] }), "A", ["B", "C"])).toBeNull();
  });

  it("biên: cập nhật thay thế cạnh cũ của chính học phần đó", () => {
    // Trước: A cần C; C cần B. Sửa A thành cần B → không chu trình (cạnh cũ A→C bị thay)
    expect(findPrerequisiteCycle(graph({ A: ["C"], C: ["B"], B: [] }), "A", ["B"])).toBeNull();
    // Sửa B thành cần A → chu trình B → A → C → B
    expect(findPrerequisiteCycle(graph({ A: ["C"], C: ["B"], B: [] }), "B", ["A"])).toEqual(["B", "A", "C", "B"]);
  });

  it("CTĐT mô phỏng (dữ liệu thật của dự án) không có chu trình", () => {
    const all = curriculum.semesters.flatMap((s) => s.courses);
    const g: PrerequisiteGraph = new Map(all.map((c) => [c.code, c.prerequisites]));
    for (const c of all) expect(findPrerequisiteCycle(g, c.code, c.prerequisites)).toBeNull();
  });
});
