import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { addBlockReason, builderReducer, initialBuilder, MAX_SECTIONS, NO_PREFS, toPayload, type BuilderAction, type BuilderState } from "@/lib/preference/builder-model";
import { MAX_ACCEPTED_SECTIONS, MAX_WISH_COURSES, preferenceInputSchema } from "@/validations/preference";

const id = (n: number) => n.toString(16).padStart(24, "0");
const run = (s: BuilderState, ...actions: BuilderAction[]) => actions.reduce(builderReducer, s);

describe("bộ soạn nguyện vọng (reducer thuần)", () => {
  it("thêm theo thứ tự, không trùng, không vượt số tối đa của đợt", () => {
    const s = run(initialBuilder([], NO_PREFS, 2), { type: "add", courseId: "a" }, { type: "add", courseId: "a" }, { type: "add", courseId: "b" }, { type: "add", courseId: "c" });
    expect(s.courses.map((c) => c.courseId)).toEqual(["a", "b"]);
    expect(s.dirty).toBe(true);
  });

  it("↑ ↓ đổi chỗ; ↑ ở đầu / ↓ ở cuối KHÔNG đổi (và không đánh dấu thay đổi)", () => {
    const base = initialBuilder([{ courseId: "a", sectionIds: [] }, { courseId: "b", sectionIds: [] }, { courseId: "c", sectionIds: [] }], NO_PREFS, 10);
    expect(run(base, { type: "moveUp", courseId: "c" }).courses.map((c) => c.courseId)).toEqual(["a", "c", "b"]);
    expect(run(base, { type: "moveDown", courseId: "a" }).courses.map((c) => c.courseId)).toEqual(["b", "a", "c"]);
    expect(run(base, { type: "moveUp", courseId: "a" })).toBe(base);
    expect(run(base, { type: "moveDown", courseId: "c" })).toBe(base);
    expect(run(base, { type: "remove", courseId: "b" }).courses.map((c) => c.courseId)).toEqual(["a", "c"]);
  });

  it("lớp chấp nhận: bật/tắt, tối đa 6; payload sắp lớp, giữ thứ tự học phần", () => {
    let s = initialBuilder([{ courseId: "a", sectionIds: [] }], NO_PREFS, 10);
    for (let i = 7; i >= 0; i--) s = builderReducer(s, { type: "toggleSection", courseId: "a", sectionId: `s${i}` });
    expect(s.courses[0].sectionIds).toHaveLength(MAX_SECTIONS);
    s = builderReducer(s, { type: "toggleSection", courseId: "a", sectionId: "s7" });
    expect(s.courses[0].sectionIds).toHaveLength(MAX_SECTIONS - 1);
    expect(toPayload(s).courses[0].sectionIds).toEqual([...s.courses[0].sectionIds].sort());
    s = builderReducer(s, { type: "setPrefs", prefs: { freeDay: 7 } });
    expect(toPayload(s).prefs).toEqual({ ...NO_PREFS, freeDay: 7 });
    expect(run(s, { type: "reset", courses: [], prefs: NO_PREFS })).toEqual(initialBuilder([], NO_PREFS, 10));
  });

  it("lý do khóa nút Thêm theo thứ tự: đã có · đã đăng ký · thiếu tiên quyết · đủ tối đa", () => {
    const s = initialBuilder([{ courseId: "a", sectionIds: [] }], NO_PREFS, 1);
    const c = { id: "b", prerequisitesMet: true, prerequisiteText: "", enrolledClassCode: null };
    expect(addBlockReason(s, { ...c, id: "a" })).toBe("Đã có trong nguyện vọng.");
    expect(addBlockReason(s, { ...c, enrolledClassCode: "SE3005-01" })).toContain("SE3005-01");
    expect(addBlockReason(s, { ...c, prerequisitesMet: false, prerequisiteText: "Cần SE1000" })).toBe("Cần SE1000");
    expect(addBlockReason(s, c)).toContain("đủ 1");
    expect(addBlockReason({ ...s, max: 2 }, c)).toBeNull();
  });
});

describe("Zod nguyện vọng ≡ Pydantic", () => {
  const ok = { courses: [{ courseId: id(1), sectionIds: [id(2)] }], prefs: NO_PREFS };

  it("hợp lệ / trường lạ / trùng học phần / trùng lớp / quá giới hạn / ngày trống sai", () => {
    expect(preferenceInputSchema.safeParse(ok).success).toBe(true);
    expect(preferenceInputSchema.safeParse({ ...ok, extra: 1 }).success).toBe(false);
    expect(preferenceInputSchema.safeParse({ ...ok, courses: [ok.courses[0], ok.courses[0]] }).success).toBe(false);
    expect(preferenceInputSchema.safeParse({ ...ok, courses: [{ courseId: id(1), sectionIds: [id(2), id(2)] }] }).success).toBe(false);
    const many = Array.from({ length: MAX_WISH_COURSES + 1 }, (_, i) => ({ courseId: id(i + 10), sectionIds: [] }));
    expect(preferenceInputSchema.safeParse({ ...ok, courses: many }).success).toBe(false);
    const seven = Array.from({ length: MAX_ACCEPTED_SECTIONS + 1 }, (_, i) => id(i + 50));
    expect(preferenceInputSchema.safeParse({ ...ok, courses: [{ courseId: id(1), sectionIds: seven }] }).success).toBe(false);
    for (const freeDay of [1, 9, 2.5]) expect(preferenceInputSchema.safeParse({ ...ok, prefs: { ...NO_PREFS, freeDay } }).success).toBe(false);
    expect(preferenceInputSchema.safeParse({ ...ok, courses: [] }).success).toBe(false);
  });

  it("cùng giới hạn với Pydantic (đọc thẳng mã nguồn backend)", () => {
    const py = readFileSync("backend/app/schemas/preference.py", "utf8");
    expect(py).toContain(`MAX_COURSES = ${MAX_WISH_COURSES}`);
    expect(py).toContain(`MAX_SECTIONS_PER_COURSE = ${MAX_ACCEPTED_SECTIONS}`);
    expect(py).toMatch(/freeDay: Annotated\[int, Field\(ge=2, le=8\)\] \| None/);
  });
});
