/**
 * LỘ TRÌNH TỐT NGHIỆP (T5.03) — hàm thuần, chạy được ở server lẫn trình duyệt, test ở tests/unit/graduation-plan.test.ts.
 *
 * Bài toán: từ chương trình đào tạo (CTĐT) + bảng điểm, sinh viên tốt nghiệp sớm nhất vào học kỳ nào,
 * mỗi kỳ nên học gì, và môn nào nằm trên "chuỗi găng" (trễ 1 kỳ là trễ tốt nghiệp)?
 *
 * Mô hình: học phần là đỉnh, tiên quyết là cạnh (B → A nghĩa là A cần B) → đồ thị có hướng KHÔNG chu trình (DAG).
 *  1. Kahn: sắp xếp tô-pô + phát hiện chu trình (CTĐT lỗi thì báo, không tính sai).            O(V + E)
 *  2. Quy hoạch động trên DAG: depth(c) = 1 + max depth(tiên quyết)  → học kỳ SỚM NHẤT;
 *                              height(c) = 1 + max height(môn mở khóa) → chuỗi dài nhất PHÍA SAU.  O(V + E)
 *     max height = cận dưới số học kỳ còn lại (dù không giới hạn tín chỉ).
 *  3. Xếp lịch danh sách (list scheduling) có giới hạn tín chỉ/kỳ: mỗi kỳ chọn các môn đã đủ tiên quyết,
 *     ưu tiên height lớn (môn "chặn" nhiều kỳ phía sau) → heuristic kinh điển, gần tối ưu cho bài toán NP-khó
 *     "xếp lịch có ràng buộc thứ tự + tài nguyên".                                                O(T · V log V)
 *  4. Độ trễ cho phép slack = latest − earliest với latest = G − height + 1 (G = kỳ tốt nghiệp dự kiến).
 *     slack = 0 → môn GĂNG.
 *
 * Giả định (ghi rõ trong báo cáo): mọi học phần mở ở mọi học kỳ chính; không tính học kỳ hè;
 * môn đang học được coi là sẽ đạt (trừ khi mô phỏng "nếu rớt").
 */

export type PlanStatus = "passed" | "failed" | "studying" | "planned";

export type PlanCourse = {
  code: string;
  credits: number;
  /** mã học phần tiên quyết */
  prerequisites: string[];
  status: PlanStatus;
  /** học kỳ đề xuất trong CTĐT (1, 2, …) */
  suggested: number;
  type: "bat-buoc" | "tu-chon";
};

export type PlanInput = {
  courses: PlanCourse[];
  /** học kỳ hiện tại của sinh viên (chỉ số trong CTĐT); null → bắt đầu sau kỳ cao nhất đã có điểm */
  currentIndex: number | null;
  /** tín chỉ tối đa mỗi học kỳ (Semester.maxCredits) */
  maxCredits: number;
  /** tổng tín chỉ cần để tốt nghiệp (Curriculum.totalCredits) */
  totalCredits: number;
  /** mô phỏng "nếu rớt X": các môn này coi như KHÔNG đạt ở kỳ hiện tại → học lại từ kỳ sau */
  failNow?: string[];
  /** mô phỏng "hoãn": môn không được học trước kỳ chỉ định */
  notBefore?: Record<string, number>;
};

export type CourseTiming = {
  /** kỳ sớm nhất có thể học (bỏ qua giới hạn tín chỉ) */
  earliest: number;
  /** kỳ muộn nhất mà vẫn tốt nghiệp đúng kỳ dự kiến */
  latest: number;
  slack: number;
  critical: boolean;
  /** kỳ được xếp trong kế hoạch */
  scheduled: number;
};

export type GraduationPlan =
  | {
      ok: true;
      /** kỳ bắt đầu lập kế hoạch */
      start: number;
      /** kỳ tốt nghiệp dự kiến (start − 1 nếu đã đạt hết) */
      graduationIndex: number;
      termsLeft: number;
      /** cận dưới số kỳ còn lại nếu không giới hạn tín chỉ (độ dài chuỗi dài nhất) */
      lowerBound: number;
      remainingCredits: number;
      plan: { index: number; credits: number; courses: string[] }[];
      timing: Record<string, CourseTiming>;
      /** một chuỗi găng dài nhất, theo thứ tự học */
      criticalChain: string[];
      /** học phần tự chọn được chọn thêm để đủ tổng tín chỉ */
      electivesChosen: string[];
    }
  | { ok: false; reason: "cycle"; cycle: string[] };

export function planGraduation(input: PlanInput): GraduationPlan {
  const failNow = new Set(input.failNow ?? []);
  const byCode = new Map(input.courses.map((c) => [c.code, c]));
  const effective = (c: PlanCourse): PlanStatus => (failNow.has(c.code) && (c.status === "studying" || c.status === "passed") ? "failed" : c.status);

  const lastWithResult = Math.max(0, ...input.courses.filter((c) => c.status === "passed" || c.status === "failed").map((c) => c.suggested));
  const start = input.currentIndex ?? lastWithResult + 1;

  // ---- Chọn tập học phần CẦN học: bắt buộc chưa đạt + tự chọn bù cho đủ tổng tín chỉ ----
  const passedCredits = input.courses.filter((c) => effective(c) === "passed").reduce((s, c) => s + c.credits, 0);
  const mandatoryLeft = input.courses.filter((c) => c.type === "bat-buoc" && effective(c) !== "passed");
  let deficit = input.totalCredits - passedCredits - mandatoryLeft.reduce((s, c) => s + c.credits, 0);
  const electivesChosen: string[] = [];
  const electivePool = input.courses
    .filter((c) => c.type === "tu-chon" && effective(c) !== "passed")
    .sort((a, b) => rankStatus(effective(a)) - rankStatus(effective(b)) || a.suggested - b.suggested || a.code.localeCompare(b.code));
  for (const e of electivePool) {
    if (deficit <= 0) break;
    electivesChosen.push(e.code);
    deficit -= e.credits;
  }
  const remaining = [...mandatoryLeft, ...electivePool.filter((e) => electivesChosen.includes(e.code))];
  const R = new Set(remaining.map((c) => c.code));
  const remainingCredits = remaining.reduce((s, c) => s + c.credits, 0);

  // Tiên quyết còn "chặn": chỉ những môn cũng nằm trong R (đã đạt / ngoài CTĐT → coi như thỏa)
  const preds = new Map<string, string[]>();
  const succs = new Map<string, string[]>();
  for (const code of R) {
    preds.set(code, []);
    succs.set(code, []);
  }
  for (const c of remaining) {
    for (const p of c.prerequisites) {
      if (!R.has(p) || p === c.code) continue;
      preds.get(c.code)!.push(p);
      succs.get(p)!.push(c.code);
    }
  }

  // ---- 1. Kahn: thứ tự tô-pô + phát hiện chu trình ----
  const indeg = new Map([...R].map((c) => [c, preds.get(c)!.length]));
  const queue = [...R].filter((c) => indeg.get(c) === 0).sort();
  const topo: string[] = [];
  while (queue.length > 0) {
    const c = queue.shift()!;
    topo.push(c);
    for (const s of succs.get(c)!) {
      indeg.set(s, indeg.get(s)! - 1);
      if (indeg.get(s) === 0) queue.push(s);
    }
  }
  if (topo.length < R.size) return { ok: false, reason: "cycle", cycle: findCycle([...R].filter((c) => !topo.includes(c)), preds) };

  // Môn ĐANG HỌC (sẽ đạt) chiếm kỳ hiện tại; môn "rớt ngay kỳ này" không học lại được trong kỳ này
  const fixedNow = new Set(remaining.filter((c) => effective(c) === "studying").map((c) => c.code));
  const notBefore = (code: string) => Math.max(failNow.has(code) ? start + 1 : start, input.notBefore?.[code] ?? 0);

  // ---- 2. Quy hoạch động: depth (kỳ sớm nhất, tính bằng kỳ tuyệt đối) và height ----
  const earliest = new Map<string, number>();
  for (const c of topo) {
    const fromPreds = Math.max(notBefore(c), ...preds.get(c)!.map((p) => earliest.get(p)! + 1));
    earliest.set(c, fixedNow.has(c) ? start : fromPreds);
  }
  const height = new Map<string, number>();
  for (const c of [...topo].reverse()) height.set(c, 1 + Math.max(0, ...succs.get(c)!.map((s) => height.get(s)!)));
  const lowerBound = R.size === 0 ? 0 : Math.max(...[...R].map((c) => earliest.get(c)! - start + height.get(c)!));

  // ---- 3. Xếp lịch danh sách có giới hạn tín chỉ ----
  const scheduled = new Map<string, number>();
  const plan: { index: number; credits: number; courses: string[] }[] = [];
  let term = start;
  const guard = start + 4 * Math.max(1, R.size) + 20; // chặn vòng lặp vô hạn nếu dữ liệu lạ
  while (scheduled.size < R.size && term <= guard) {
    const ready = [...R]
      .filter((c) => !scheduled.has(c) && notBefore(c) <= term && preds.get(c)!.every((p) => scheduled.has(p) && scheduled.get(p)! < term))
      .sort(
        (a, b) =>
          Number(fixedNow.has(b) && term === start) - Number(fixedNow.has(a) && term === start) || // môn đang học: luôn ở kỳ hiện tại
          height.get(b)! - height.get(a)! ||
          byCode.get(a)!.suggested - byCode.get(b)!.suggested ||
          succs.get(b)!.length - succs.get(a)!.length ||
          a.localeCompare(b),
      );
    let credits = 0;
    const picked: string[] = [];
    for (const c of ready) {
      const cr = byCode.get(c)!.credits;
      const forced = fixedNow.has(c) && term === start;
      if (forced || credits + cr <= input.maxCredits || (picked.length === 0 && cr > input.maxCredits)) {
        picked.push(c);
        credits += cr;
      }
    }
    for (const c of picked) scheduled.set(c, term);
    if (picked.length > 0) plan.push({ index: term, credits, courses: picked });
    term++;
  }

  const graduationIndex = plan.length > 0 ? Math.max(...plan.map((p) => p.index)) : start - 1;

  // ---- 4. Độ trễ cho phép theo mốc tốt nghiệp dự kiến ----
  const timing: Record<string, CourseTiming> = {};
  for (const c of R) {
    const latest = graduationIndex - height.get(c)! + 1;
    const slack = latest - earliest.get(c)!;
    timing[c] = { earliest: earliest.get(c)!, latest, slack, critical: slack <= 0, scheduled: scheduled.get(c)! };
  }

  // Một chuỗi găng: bắt đầu ở môn găng có height lớn nhất, đi theo môn mở khóa cũng găng & height giảm 1
  const criticalChain: string[] = [];
  let cur = [...R].filter((c) => timing[c].critical).sort((a, b) => height.get(b)! - height.get(a)! || earliest.get(a)! - earliest.get(b)! || a.localeCompare(b))[0];
  while (cur) {
    criticalChain.push(cur);
    cur = succs
      .get(cur)!
      .filter((s) => timing[s].critical && height.get(s) === height.get(cur!)! - 1)
      .sort()[0];
  }

  return {
    ok: true,
    start,
    graduationIndex,
    termsLeft: Math.max(0, graduationIndex - start + 1),
    lowerBound,
    remainingCredits,
    plan,
    timing,
    criticalChain,
    electivesChosen,
  };
}

/**
 * "Nếu rớt / hoãn môn X" → tốt nghiệp trễ thêm bao nhiêu kỳ so với kế hoạch hiện tại (0 = không ảnh hưởng).
 * - Môn ĐANG HỌC: rớt ở kỳ này → học lại từ kỳ sau.
 * - Môn CHƯA HỌC: lùi sang kỳ ngay sau kỳ đã xếp (rớt khi học, hoặc không đăng ký kịp).
 * null: môn không nằm trong kế hoạch (đã đạt) hoặc CTĐT có chu trình.
 */
export function delayIfFail(input: PlanInput, code: string): number | null {
  const base = planGraduation(input);
  if (!base.ok || !base.timing[code]) return null;
  const course = input.courses.find((c) => c.code === code);
  const worse =
    course?.status === "studying"
      ? planGraduation({ ...input, failNow: [...(input.failNow ?? []), code] })
      : planGraduation({ ...input, notBefore: { ...input.notBefore, [code]: base.timing[code].scheduled + 1 } });
  if (!worse.ok) return null;
  return worse.graduationIndex - base.graduationIndex;
}

function rankStatus(s: PlanStatus): number {
  return s === "studying" ? 0 : s === "failed" ? 1 : 2;
}

/** Tìm 1 chu trình trong các đỉnh còn lại sau Kahn (để báo lỗi dễ hiểu: "A → B → A"). */
function findCycle(nodes: string[], preds: Map<string, string[]>): string[] {
  const inSet = new Set(nodes);
  const startNode = nodes.sort()[0];
  const path: string[] = [];
  const seen = new Map<string, number>();
  let cur: string | undefined = startNode;
  while (cur && !seen.has(cur)) {
    seen.set(cur, path.length);
    path.push(cur);
    cur = preds.get(cur)!.find((p) => inSet.has(p));
  }
  return cur ? [...path.slice(seen.get(cur)!), cur] : path;
}
