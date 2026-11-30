import { describe, expect, it } from "vitest";
import { termLabelOf } from "@/lib/academic";
import { delayIfFail, planGraduation, type PlanCourse, type PlanInput } from "@/lib/graduation-plan";

const c = (code: string, credits: number, prerequisites: string[] = [], status: PlanCourse["status"] = "planned", suggested = 1, type: PlanCourse["type"] = "bat-buoc"): PlanCourse => ({
  code,
  credits,
  prerequisites,
  status,
  suggested,
  type,
});
const input = (courses: PlanCourse[], over: Partial<PlanInput> = {}): PlanInput => ({
  courses,
  currentIndex: 1,
  maxCredits: 25,
  totalCredits: courses.filter((x) => x.type === "bat-buoc").reduce((s, x) => s + x.credits, 0),
  ...over,
});
const ok = (r: ReturnType<typeof planGraduation>) => {
  if (!r.ok) throw new Error("expected ok");
  return r;
};

describe("lộ trình tốt nghiệp — chuỗi tiên quyết", () => {
  it("chuỗi thẳng A → B → C cần đúng 3 kỳ, cả 3 môn đều găng", () => {
    const r = ok(planGraduation(input([c("A", 3), c("B", 3, ["A"]), c("C", 3, ["B"])])));
    expect(r.termsLeft).toBe(3);
    expect(r.lowerBound).toBe(3);
    expect(r.criticalChain).toEqual(["A", "B", "C"]);
    expect(r.plan.map((p) => p.courses)).toEqual([["A"], ["B"], ["C"]]);
  });

  it("kim cương: môn ở nhánh ngắn có slack > 0, không găng", () => {
    // A → B → D và A → C → E → D ... : D cần B và E; E cần C; B, C cần A. Nhánh B ngắn hơn nhánh C → E
    const r = ok(planGraduation(input([c("A", 3), c("B", 3, ["A"]), c("C", 3, ["A"]), c("E", 3, ["C"]), c("D", 3, ["B", "E"])])));
    expect(r.termsLeft).toBe(4);
    expect(r.timing.B.critical).toBe(false);
    expect(r.timing.B.slack).toBe(1);
    expect(r.criticalChain).toEqual(["A", "C", "E", "D"]);
  });

  it("phát hiện chu trình tiên quyết thay vì tính sai", () => {
    const r = planGraduation(input([c("A", 3, ["B"]), c("B", 3, ["A"]), c("X", 3)]));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.cycle).toEqual(["A", "B", "A"]);
  });
});

describe("lộ trình tốt nghiệp — giới hạn tín chỉ", () => {
  it("không ràng buộc thứ tự nhưng 30 TC với tối đa 15 TC/kỳ → 2 kỳ (cận dưới chỉ 1)", () => {
    const r = ok(planGraduation(input([c("A", 5), c("B", 5), c("C", 5), c("D", 5), c("E", 5), c("F", 5)], { maxCredits: 15 })));
    expect(r.lowerBound).toBe(1);
    expect(r.termsLeft).toBe(2);
    expect(r.plan.every((p) => p.credits <= 15)).toBe(true);
  });

  it("ưu tiên môn chặn chuỗi dài (height): X → Y → Z học trước L1 → M1, L2 → M2 → 4 kỳ thay vì 5", () => {
    // Mọi môn cùng kỳ đề xuất, cùng số môn mở khóa → chỉ height phân biệt được. Bỏ ưu tiên height: L1, L2 | M1, M2 | X | Y | Z = 5 kỳ.
    const r = ok(
      planGraduation(input([c("L1", 4), c("L2", 4), c("M1", 4, ["L1"]), c("M2", 4, ["L2"]), c("X", 4), c("Y", 4, ["X"]), c("Z", 4, ["Y"])], { maxCredits: 8 })),
    );
    expect(r.plan[0].courses).toContain("X");
    expect(r.termsLeft).toBe(4);
    expect(r.lowerBound).toBe(3);
  });

  it("môn nặng hơn mức tối đa vẫn được xếp riêng 1 kỳ (không lặp vô hạn)", () => {
    const r = ok(planGraduation(input([c("KL", 30)], { maxCredits: 25 })));
    expect(r.termsLeft).toBe(1);
  });
});

describe("lộ trình tốt nghiệp — trạng thái học tập", () => {
  it("đã đạt hết → 0 kỳ còn lại", () => {
    const r = ok(planGraduation(input([c("A", 3, [], "passed"), c("B", 3, ["A"], "passed")], { currentIndex: 5 })));
    expect(r.termsLeft).toBe(0);
    expect(r.remainingCredits).toBe(0);
  });

  it("môn rớt phải học lại; môn đang học chiếm kỳ hiện tại, môn sau nó từ kỳ kế", () => {
    const r = ok(planGraduation(input([c("A", 3, [], "failed"), c("S", 3, [], "studying"), c("T", 3, ["S"])], { currentIndex: 4 })));
    expect(r.timing.A.scheduled).toBe(4);
    expect(r.timing.S.scheduled).toBe(4);
    expect(r.timing.T.scheduled).toBe(5);
    expect(r.graduationIndex).toBe(5);
  });

  it("tự chọn chỉ thêm khi thiếu tín chỉ; ưu tiên môn đang học", () => {
    const courses = [c("M", 6), c("E1", 3, [], "planned", 1, "tu-chon"), c("E2", 3, [], "studying", 2, "tu-chon"), c("E3", 3, [], "planned", 1, "tu-chon")];
    expect(ok(planGraduation(input(courses, { totalCredits: 6 }))).electivesChosen).toEqual([]);
    expect(ok(planGraduation(input(courses, { totalCredits: 9 }))).electivesChosen).toEqual(["E2"]);
    expect(ok(planGraduation(input(courses, { totalCredits: 12 }))).electivesChosen).toEqual(["E2", "E1"]);
  });
});

describe("mô phỏng \"nếu rớt môn X\"", () => {
  const courses = [c("S", 3, [], "studying"), c("T", 3, ["S"]), c("U", 3, ["T"]), c("L", 3, [], "studying"), c("Q", 3)];
  const base = input(courses, { currentIndex: 6 });

  it("rớt môn găng → trễ đúng 1 kỳ", () => {
    expect(ok(planGraduation(base)).graduationIndex).toBe(8);
    expect(delayIfFail(base, "S")).toBe(1);
  });

  it("rớt môn có dư thời gian → không ảnh hưởng ngày tốt nghiệp", () => {
    expect(delayIfFail(base, "L")).toBe(0);
  });

  it("hoãn môn chưa học: găng (T) → trễ 1 kỳ; dư thời gian (Q) → 0; môn đã đạt → null", () => {
    expect(delayIfFail(base, "T")).toBe(1);
    expect(delayIfFail(base, "Q")).toBe(0);
    expect(delayIfFail(input([...courses, c("P", 3, [], "passed")], { currentIndex: 6 }), "P")).toBeNull();
  });
});

describe("tên học kỳ theo khóa", () => {
  it("khóa 2024: HK1 = HK1 2024–2025, HK6 = HK2 2026–2027, HK9 = HK1 2028–2029", () => {
    expect(termLabelOf(2024, 1)).toBe("HK1 2024–2025");
    expect(termLabelOf(2024, 6)).toBe("HK2 2026–2027");
    expect(termLabelOf(2024, 9)).toBe("HK1 2028–2029");
  });
});

describe("bố cục bản đồ tuyến (barycenter)", () => {
  it("ga nối nhau được xếp cùng hàng → đường nối đi ngang, không cắt chéo", async () => {
    const { layoutMetro } = await import("@/lib/metro-layout");
    // cột 1: A, B; cột 2: Y cần B, X cần A (mã đặt ngược để thứ tự chữ cái gây cắt chéo nếu không sắp xếp)
    const l = layoutMetro(
      [
        { code: "A", column: 1, prerequisites: [] },
        { code: "B", column: 1, prerequisites: [] },
        { code: "Y", column: 2, prerequisites: ["A"] },
        { code: "X", column: 2, prerequisites: ["B"] },
      ],
      [1, 2],
    );
    expect(l.stations.Y.row).toBe(l.stations.A.row);
    expect(l.stations.X.row).toBe(l.stations.B.row);
    expect(l.edges).toHaveLength(2);
  });

  it("bỏ qua cạnh đi ngược cột (dữ liệu lạ) và ga ngoài các cột", async () => {
    const { layoutMetro } = await import("@/lib/metro-layout");
    const l = layoutMetro(
      [
        { code: "A", column: 2, prerequisites: ["B"] },
        { code: "B", column: 3, prerequisites: [] },
        { code: "Z", column: 9, prerequisites: [] },
      ],
      [2, 3],
    );
    expect(l.edges).toHaveLength(0);
    expect(l.stations.Z).toBeUndefined();
  });
});
