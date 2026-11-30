import { slotsConflict } from "./schedule-conflict";
import { dayLabel, type Slot } from "./types";

/**
 * XẾP THỜI KHÓA BIỂU TỰ ĐỘNG (T5.04) — hàm thuần, chạy trên trình duyệt như `evaluateRegistration`.
 * Test: tests/unit/schedule-builder.test.ts.
 *
 * Bài toán: SV chọn N học phần; mỗi học phần có vài lớp (mỗi lớp vài buổi/tuần). Chọn ĐÚNG 1 lớp cho mỗi học phần sao cho
 * không 2 buổi nào trùng (luật 3, dùng lại `slotsConflict`) và TKB "đẹp" nhất theo sở thích.
 * Đây là bài toán thỏa mãn ràng buộc (CSP) — tổng số tổ hợp = tích số lớp (8 HP × 4 lớp = 65.536).
 *
 * Thuật toán: QUAY LUI + CẮT NHÁNH
 *  - MRV (minimum remaining values): xếp học phần ÍT lớp hợp lệ nhất trước → sai sớm, cắt sớm.
 *  - Forward checking: sau mỗi lựa chọn, nếu một học phần chưa xếp không còn lớp nào hợp lệ → quay lui ngay.
 *  - Giữ top-K phương án có điểm phạt THẤP nhất; giới hạn số nút duyệt để không treo trình duyệt.
 * Không có phương án → giải thích bằng cặp học phần LUÔN trùng (mọi lớp của A trùng mọi lớp của B).
 *
 * Server vẫn là nơi quyết định: phương án chỉ được "áp dụng" vào danh sách đang chọn, SV gửi → server kiểm tra lại mọi luật.
 */

export type BuilderSection = { id: string; code: string; schedule: Slot[]; full: boolean };
export type BuilderCourse = { id: string; code: string; name: string; credits: number; sections: BuilderSection[] };

export type SchedulePreferences = {
  /** tránh tiết 1–3 (buổi sáng sớm) */
  avoidEarly: boolean;
  /** tránh buổi tối (tiết 13–16) */
  avoidEvening: boolean;
  /** gom vào ít ngày nhất */
  compactDays: boolean;
  /** muốn trống trọn 1 thứ (2…8), null = không */
  freeDay: number | null;
  /** hạn chế giờ trống giữa 2 buổi trong cùng ngày */
  minimizeGaps: boolean;
  /** cho phép lớp đã đầy (để vào danh sách chờ) */
  allowFull: boolean;
};

export const DEFAULT_PREFERENCES: SchedulePreferences = {
  avoidEarly: false,
  avoidEvening: true,
  compactDays: true,
  freeDay: null,
  minimizeGaps: true,
  allowFull: false,
};

export type ScheduleOption = {
  picks: { courseId: string; courseCode: string; sectionId: string; sectionCode: string }[];
  /** điểm phạt (thấp = tốt) */
  penalty: number;
  stats: { days: number; early: number; evening: number; gaps: number; freeDays: number[] };
  reasons: string[];
};

export type BuildResult = {
  options: ScheduleOption[];
  /** số nút đã duyệt trong cây tìm kiếm */
  explored: number;
  /** tổng số tổ hợp nếu duyệt vét cạn (để so sánh hiệu quả cắt nhánh) */
  combinations: number;
  truncated: boolean;
  problem:
    | null
    | { kind: "credits"; total: number; max: number }
    | { kind: "no-section"; courses: { code: string; why: "full" | "conflict-enrolled" | "none" }[] }
    | { kind: "conflict"; pairs: [string, string][] };
};

export type BuildInput = {
  courses: BuilderCourse[];
  /** lớp đã đăng ký — cố định, không đổi */
  fixed: { code: string; schedule: Slot[] }[];
  fixedCredits: number;
  maxCredits: number;
  prefs: SchedulePreferences;
  topK?: number;
  nodeLimit?: number;
};

const W = { early: 3, evening: 4, day: 6, freeDayViolated: 40, gap: 1 } as const;

function sectionsConflict(a: Slot[], b: Slot[]): boolean {
  return a.some((x) => b.some((y) => slotsConflict(x, y)));
}

/** Chấm điểm 1 TKB (gồm cả lớp đã đăng ký). Tính theo khung tuần, bỏ qua tuần học. */
export function scoreTimetable(slots: Slot[], prefs: SchedulePreferences): Omit<ScheduleOption, "picks"> {
  const byDay = new Map<number, Slot[]>();
  for (const s of slots) byDay.set(s.dayOfWeek, [...(byDay.get(s.dayOfWeek) ?? []), s]);
  const early = slots.filter((s) => s.startPeriod <= 3).length;
  const evening = slots.filter((s) => s.startPeriod >= 13).length;
  let gaps = 0;
  for (const list of byDay.values()) {
    const sorted = [...list].sort((a, b) => a.startPeriod - b.startPeriod);
    for (let i = 1; i < sorted.length; i++) gaps += Math.max(0, sorted[i].startPeriod - sorted[i - 1].endPeriod - 1);
  }
  const days = byDay.size;
  const freeDays = [2, 3, 4, 5, 6, 7].filter((d) => !byDay.has(d));

  let penalty = 0;
  const reasons: string[] = [];
  if (prefs.avoidEarly) {
    penalty += early * W.early;
    if (early === 0) reasons.push("Không học tiết 1–3");
  }
  if (prefs.avoidEvening) {
    penalty += evening * W.evening;
    if (evening === 0) reasons.push("Không học buổi tối");
  }
  if (prefs.compactDays) {
    penalty += days * W.day;
    reasons.push(`Học ${days} ngày/tuần`);
  }
  if (prefs.freeDay !== null) {
    // Không đáp ứng được thì NÓI RÕ (ví dụ học phần chỉ còn lớp vào đúng thứ đó) — tránh SV tưởng sở thích bị bỏ qua
    if (byDay.has(prefs.freeDay)) {
      penalty += W.freeDayViolated;
      reasons.push(`Không trống được ${dayLabel(prefs.freeDay)}`);
    } else reasons.push(`Trống ${dayLabel(prefs.freeDay)}`);
  }
  if (prefs.minimizeGaps) {
    penalty += gaps * W.gap;
    reasons.push(gaps === 0 ? "Không có giờ trống giữa 2 buổi" : `${gaps} tiết trống giữa các buổi`);
  }
  return { penalty, stats: { days, early, evening, gaps, freeDays }, reasons };
}

export function buildSchedules(input: BuildInput): BuildResult {
  const topK = input.topK ?? 5;
  const nodeLimit = input.nodeLimit ?? 200_000;
  const fixedSlots = input.fixed.flatMap((f) => f.schedule);
  const combinations = input.courses.reduce((n, c) => n * Math.max(1, c.sections.length), 1);
  const empty = (problem: BuildResult["problem"], explored = 0, truncated = false): BuildResult => ({ options: [], explored, combinations, truncated, problem });

  const total = input.fixedCredits + input.courses.reduce((s, c) => s + c.credits, 0);
  if (total > input.maxCredits) return empty({ kind: "credits", total, max: input.maxCredits });
  if (input.courses.length === 0) return empty(null);

  // Miền giá trị của mỗi học phần: lớp mở, (không đầy), không trùng lớp đã đăng ký
  const domains = input.courses.map((c) => ({
    course: c,
    options: c.sections.filter((s) => (input.prefs.allowFull || !s.full) && !sectionsConflict(s.schedule, fixedSlots)),
  }));
  const dead = domains.filter((d) => d.options.length === 0);
  if (dead.length > 0) {
    return empty({
      kind: "no-section",
      courses: dead.map((d) => ({
        code: d.course.code,
        why: d.course.sections.length === 0 ? "none" : d.course.sections.every((s) => s.full && !input.prefs.allowFull) ? "full" : "conflict-enrolled",
      })),
    });
  }

  // MRV: học phần ít lựa chọn nhất xếp trước
  domains.sort((a, b) => a.options.length - b.options.length || a.course.code.localeCompare(b.course.code));

  const best: ScheduleOption[] = [];
  const chosen: BuilderSection[] = [];
  let explored = 0;
  let truncated = false;

  const compatible = (s: BuilderSection) => chosen.every((c) => !sectionsConflict(s.schedule, c.schedule));

  /**
   * NHÁNH-VÀ-CẬN: phạt tiết sớm / buổi tối / số ngày / vi phạm ngày trống chỉ TĂNG khi thêm buổi
   * (riêng giờ trống có thể GIẢM vì buổi mới lấp chỗ trống) → phạt của phần đã xếp, BỎ giờ trống, là cận dưới hợp lệ
   * của mọi phương án đầy đủ trong nhánh. Cận dưới ≥ phương án thứ K đang giữ → cắt cả nhánh.
   */
  const lowerBound = (slots: Slot[]) => {
    const s = scoreTimetable(slots, input.prefs);
    return s.penalty - (input.prefs.minimizeGaps ? s.stats.gaps * W.gap : 0);
  };
  const worstKept = () => (best.length < topK ? Number.POSITIVE_INFINITY : best[best.length - 1].penalty);

  const dfs = (i: number) => {
    if (truncated) return;
    const base = [...fixedSlots, ...chosen.flatMap((s) => s.schedule)];
    if (i < domains.length && lowerBound(base) > worstKept()) return;
    if (i === domains.length) {
      const scored = scoreTimetable([...fixedSlots, ...chosen.flatMap((s) => s.schedule)], input.prefs);
      const option: ScheduleOption = {
        ...scored,
        picks: chosen.map((s, k) => ({ courseId: domains[k].course.id, courseCode: domains[k].course.code, sectionId: s.id, sectionCode: s.code })),
      };
      best.push(option);
      best.sort((a, b) => a.penalty - b.penalty || a.picks.map((p) => p.sectionCode).join().localeCompare(b.picks.map((p) => p.sectionCode).join()));
      if (best.length > topK) best.pop();
      return;
    }
    // Thử lớp "rẻ" trước (cận dưới nhỏ) → sớm có phương án tốt → cận chặt hơn → cắt được nhiều nhánh hơn
    const ordered = domains[i].options
      .map((s) => ({ s, lb: lowerBound([...base, ...s.schedule]) }))
      .sort((a, b) => a.lb - b.lb || a.s.code.localeCompare(b.s.code));
    for (const { s, lb } of ordered) {
      if (lb > worstKept()) break; // các lớp sau còn đắt hơn → bỏ cả phần còn lại
      // Kiểm tra cờ dừng TRƯỚC khi đếm: không thì mỗi tầng cha còn duyệt thêm 1 nút sau khi đã chạm giới hạn (lỗi bắt bằng unit test)
      if (truncated) return;
      if (++explored > nodeLimit) {
        truncated = true;
        return;
      }
      if (!compatible(s)) continue;
      chosen.push(s);
      // Forward checking: mọi học phần phía sau còn ít nhất 1 lớp không trùng các lớp đã chọn
      const viable = domains.slice(i + 1).every((d) => d.options.some((o) => compatible(o)));
      if (viable) dfs(i + 1);
      chosen.pop();
    }
  };
  dfs(0);

  if (best.length === 0 && !truncated) {
    // Giải thích: cặp học phần mà MỌI lớp của A trùng MỌI lớp của B
    const pairs: [string, string][] = [];
    for (let a = 0; a < domains.length; a++)
      for (let b = a + 1; b < domains.length; b++)
        if (domains[a].options.every((x) => domains[b].options.every((y) => sectionsConflict(x.schedule, y.schedule))))
          pairs.push([domains[a].course.code, domains[b].course.code].sort() as [string, string]);
    return empty({ kind: "conflict", pairs }, explored);
  }
  return { options: best, explored, combinations, truncated, problem: null };
}
