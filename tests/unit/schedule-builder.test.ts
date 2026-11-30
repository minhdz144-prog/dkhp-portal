import { describe, expect, it } from "vitest";
import { buildSchedules, DEFAULT_PREFERENCES, scoreTimetable, type BuilderCourse, type SchedulePreferences, type Slot } from "@/server/rules";

const W = Array.from({ length: 15 }, (_, i) => i + 1);
const slot = (dayOfWeek: number, startPeriod: number, endPeriod: number, weeks = W): Slot => ({ dayOfWeek, startPeriod, endPeriod, weeks });
const sec = (code: string, slots: Slot[], full = false) => ({ id: code, code, schedule: slots, full });
const course = (code: string, sections: ReturnType<typeof sec>[], credits = 3): BuilderCourse => ({ id: code, code, name: code, credits, sections });
const prefs = (over: Partial<SchedulePreferences> = {}): SchedulePreferences => ({ ...DEFAULT_PREFERENCES, ...over });
const run = (courses: BuilderCourse[], over: Partial<Parameters<typeof buildSchedules>[0]> = {}) =>
  buildSchedules({ courses, fixed: [], fixedCredits: 0, maxCredits: 25, prefs: prefs(), ...over });

describe("xếp TKB tự động — tính đúng", () => {
  it("mọi phương án không có 2 buổi trùng nhau", () => {
    const r = run([
      course("A", [sec("A1", [slot(2, 1, 3)]), sec("A2", [slot(3, 1, 3)])]),
      course("B", [sec("B1", [slot(2, 1, 3)]), sec("B2", [slot(2, 4, 6)])]),
      course("C", [sec("C1", [slot(3, 1, 3)]), sec("C2", [slot(4, 1, 3)])]),
    ]);
    expect(r.options.length).toBeGreaterThan(0);
    for (const o of r.options) {
      const codes = o.picks.map((p) => p.sectionCode);
      expect(new Set(o.picks.map((p) => p.courseCode)).size).toBe(3); // mỗi học phần đúng 1 lớp
      expect(!(codes.includes("A1") && codes.includes("B1"))).toBe(true);
      expect(!(codes.includes("A2") && codes.includes("C1"))).toBe(true);
    }
  });

  it("tôn trọng lớp đã đăng ký: lớp trùng lớp cố định bị loại", () => {
    const r = run([course("A", [sec("A1", [slot(2, 1, 3)]), sec("A2", [slot(5, 7, 9)])])], { fixed: [{ code: "X", schedule: [slot(2, 2, 4)] }], fixedCredits: 3 });
    expect(r.options.map((o) => o.picks[0].sectionCode)).toEqual(["A2"]);
  });

  it("hai lớp học cách tuần (lẻ/chẵn) cùng khung giờ KHÔNG trùng", () => {
    const odd = W.filter((w) => w % 2 === 1);
    const even = W.filter((w) => w % 2 === 0);
    const r = run([course("A", [sec("A1", [slot(2, 1, 3, odd)])]), course("B", [sec("B1", [slot(2, 1, 3, even)])])]);
    expect(r.options).toHaveLength(1);
  });

  it("lớp đầy bị bỏ qua, trừ khi cho phép (để vào danh sách chờ)", () => {
    const courses = [course("A", [sec("A1", [slot(2, 1, 3)], true), sec("A2", [slot(3, 1, 3)])])];
    expect(run(courses).options.map((o) => o.picks[0].sectionCode)).toEqual(["A2"]);
    expect(run(courses, { prefs: prefs({ allowFull: true }) }).options).toHaveLength(2);
  });
});

describe("xếp TKB tự động — không có phương án thì giải thích", () => {
  it("vượt tín chỉ tối đa", () => {
    const r = run([course("A", [sec("A1", [slot(2, 1, 3)])], 4)], { fixedCredits: 22, maxCredits: 25 });
    expect(r.problem).toEqual({ kind: "credits", total: 26, max: 25 });
  });

  it("học phần không còn lớp: tất cả đầy / trùng lớp đã đăng ký", () => {
    const r = run([course("A", [sec("A1", [slot(2, 1, 3)], true)]), course("B", [sec("B1", [slot(2, 1, 3)])])], { fixed: [{ code: "X", schedule: [slot(2, 1, 1)] }] });
    expect(r.problem).toEqual({ kind: "no-section", courses: [{ code: "A", why: "full" }, { code: "B", why: "conflict-enrolled" }] });
  });

  it("chỉ ra cặp học phần LUÔN trùng nhau", () => {
    const r = run([
      course("A", [sec("A1", [slot(2, 1, 3)]), sec("A2", [slot(3, 1, 3)])]),
      course("B", [sec("B1", [slot(2, 2, 3)]), sec("B2", [slot(3, 3, 5)])]),
      course("C", [sec("C1", [slot(6, 1, 3)])]),
    ]);
    // A1–B2 không trùng (khác thứ) → A, B không "luôn trùng" → có phương án
    expect(r.options.length).toBeGreaterThan(0);
    const r2 = run([course("A", [sec("A1", [slot(2, 1, 3)]), sec("A2", [slot(3, 1, 3)])]), course("B", [sec("B1", [slot(2, 2, 3), slot(3, 2, 3)])])]);
    expect(r2.options).toHaveLength(0);
    expect(r2.problem).toEqual({ kind: "conflict", pairs: [["A", "B"]] });
  });
});

describe("xếp TKB tự động — sở thích", () => {
  it("ưu tiên trống Thứ 7 khi được yêu cầu", () => {
    const courses = [course("A", [sec("A-T7", [slot(7, 4, 6)]), sec("A-T4", [slot(4, 4, 6)])])];
    expect(run(courses, { prefs: prefs({ freeDay: 7 }) }).options[0].picks[0].sectionCode).toBe("A-T4");
  });

  it("gom ngày: 2 lớp cùng 1 ngày tốt hơn 2 ngày", () => {
    const courses = [course("A", [sec("A1", [slot(2, 1, 3)])]), course("B", [sec("B-cung-ngay", [slot(2, 4, 6)]), sec("B-khac-ngay", [slot(5, 1, 3)])])];
    expect(run(courses).options[0].picks.find((p) => p.courseCode === "B")!.sectionCode).toBe("B-cung-ngay");
  });

  it("đếm giờ trống, tiết sớm, buổi tối", () => {
    const s = scoreTimetable([slot(2, 1, 3), slot(2, 7, 9), slot(3, 13, 15)], prefs({ avoidEarly: true }));
    expect(s.stats).toMatchObject({ days: 2, early: 1, evening: 1, gaps: 3 });
  });
});

describe("xếp TKB tự động — hiệu năng", () => {
  it("8 học phần × 4 lớp (65.536 tổ hợp): cắt nhánh duyệt ít hơn nhiều, < 200 ms", () => {
    // mỗi học phần có 4 lớp ở 4 khung khác nhau; các học phần chia sẻ khung → nhiều xung đột
    const frames = [slot(2, 1, 3), slot(2, 4, 6), slot(3, 1, 3), slot(3, 4, 6), slot(4, 1, 3), slot(4, 4, 6), slot(5, 1, 3), slot(5, 4, 6), slot(6, 1, 3), slot(6, 4, 6), slot(7, 1, 3), slot(7, 4, 6)];
    const courses = Array.from({ length: 8 }, (_, i) => course(`C${i}`, Array.from({ length: 4 }, (_, j) => sec(`C${i}-${j}`, [frames[(i * 3 + j * 5) % frames.length]]))));
    const t0 = performance.now();
    const r = run(courses);
    const ms = performance.now() - t0;
    expect(r.combinations).toBe(65_536);
    expect(r.options.length).toBeGreaterThan(0);
    expect(r.explored).toBeLessThan(r.combinations);
    expect(ms).toBeLessThan(200);
  });

  it("giới hạn số nút → dừng sớm, báo truncated", () => {
    const frames = Array.from({ length: 10 }, (_, i) => slot(2 + (i % 6), 1 + 3 * Math.floor(i / 6), 3 + 3 * Math.floor(i / 6)));
    const courses = Array.from({ length: 6 }, (_, i) => course(`C${i}`, frames.map((f, j) => sec(`C${i}-${j}`, [f]))));
    const r = run(courses, { nodeLimit: 50 });
    expect(r.truncated).toBe(true);
    expect(r.explored).toBeLessThanOrEqual(51);
  });
});

describe("xếp TKB tự động — nhánh-và-cận KHÔNG bỏ sót phương án tối ưu", () => {
  // PRNG hạt giống cố định → lặp lại được
  let seed = 20261110;
  const rnd = (n: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed % n;
  };
  // Dồn buổi học vào ít ngày → hay có cảnh buổi mới LẤP giờ trống (trường hợp làm cận dưới sai nếu tính cả giờ trống)
  // tiết bắt đầu + độ dài tự do → giờ trống nhận mọi giá trị (không chỉ bội số 3)
  const randomSlot = (): Slot => {
    const start = 1 + rnd(12);
    return slot(2 + rnd(3), start, start + 1 + rnd(2));
  };

  it("400 bài toán ngẫu nhiên, giữ top-1: điểm phạt tốt nhất = kết quả vét cạn mọi tổ hợp", () => {
    for (let t = 0; t < 400; t++) {
      const courses = Array.from({ length: 2 + rnd(4) }, (_, i) =>
        course(`C${i}`, Array.from({ length: 1 + rnd(4) }, (_, j) => sec(`C${i}-${j}`, Array.from({ length: 1 + rnd(2) }, randomSlot)))),
      );
      const p = prefs({ avoidEarly: rnd(2) === 1, avoidEvening: rnd(2) === 1, freeDay: rnd(3) === 0 ? 2 + rnd(6) : null });
      // vét cạn
      let bruteBest = Number.POSITIVE_INFINITY;
      const walk = (i: number, picked: Slot[][]) => {
        if (i === courses.length) {
          const all = picked.flat();
          const clash = picked.some((a, x) => picked.some((b, y) => x < y && a.some((s1) => b.some((s2) => s1.dayOfWeek === s2.dayOfWeek && s1.startPeriod <= s2.endPeriod && s2.startPeriod <= s1.endPeriod))));
          if (!clash) bruteBest = Math.min(bruteBest, scoreTimetable(all, p).penalty);
          return;
        }
        for (const s of courses[i].sections) walk(i + 1, [...picked, s.schedule]);
      };
      walk(0, []);
      const r = run(courses, { prefs: p, maxCredits: 99, topK: 1 });
      expect(r.options[0]?.penalty ?? Number.POSITIVE_INFINITY).toBe(bruteBest);
    }
  });
});

describe("xếp TKB tự động — phản ví dụ cho cận dưới SAI", () => {
  it("lớp lấp giờ trống đến SAU: cận không được tính giờ trống, nếu không sẽ cắt mất phương án tối ưu", () => {
    // B cố định T2 tiết 1–2. A-xa (T2 tiết 11–12) tạo 8 tiết trống — nhưng C-giữa (T2 tiết 3–10) lấp kín sau đó.
    // Tối ưu: B + A-xa + C-giữa = 1 ngày, 0 tiết trống → phạt 6. Đi nhánh A-gần (T3) trước → tìm được phạt 12.
    // Cận SAI (tính cả 8 tiết trống) của A-xa = 6 + 8 = 14 > 12 → cắt nhầm, trả về 12.
    const r = run(
      [
        course("A", [sec("A-gan", [slot(3, 1, 2)]), sec("A-xa", [slot(2, 11, 12)])]),
        course("B", [sec("B1", [slot(2, 1, 2)])]),
        course("C", [sec("C-giua", [slot(2, 3, 10)]), sec("C-khac", [slot(3, 3, 4)])]),
      ],
      { topK: 1 },
    );
    expect(r.options[0].penalty).toBe(6);
    expect(r.options[0].picks.map((p) => p.sectionCode).sort()).toEqual(["A-xa", "B1", "C-giua"]);
  });
});

describe("xếp TKB tự động — minh bạch khi không đáp ứng được sở thích", () => {
  it("học phần chỉ còn lớp vào đúng thứ muốn trống → vẫn xếp, ghi rõ 'Không trống được'", () => {
    const r = run([course("A", [sec("A-T6", [slot(6, 10, 12)])])], { prefs: prefs({ freeDay: 6 }) });
    expect(r.options[0].reasons).toContain("Không trống được Thứ 6");
  });
});
