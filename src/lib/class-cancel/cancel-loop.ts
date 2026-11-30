import type { ServiceResult } from "@/types/result";

/**
 * VÒNG LẶP HỦY LỚP (Gđ 13) — trình duyệt của PĐT gọi lần lượt "dọn tiếp" (mỗi lượt ≤ 10 s ở máy chủ, khóa thuê theo lớp).
 * Thuần (không React) → vitest kiểm cả bộ điều khiển (`driveCancel`, `driveBulkCancel`), mẫu `src/lib/preference/apply-loop.ts`.
 * Quy tắc an toàn:
 *  - HẾT GIỜ phía Next / lỗi mạng → TẠM DỪNG, KHÔNG tự gọi lại (máy chủ có thể vẫn đang dọn) → PĐT bấm "Tiếp tục hủy".
 *  - `busy` (tab/người khác đang dọn lớp này) → lùi 3 s rồi thử lại, 10 lần liền → tạm dừng, báo rõ.
 *  - Không dọn thêm được ai mà còn chỗ đang giữ (lượt đăng ký dở dang) → tạm dừng (5′ sau lúc hủy hệ thống tự thu hồi).
 *  - HỦY HÀNG LOẠT 2 PHA (red team RT4): pha A đổi trạng thái CẢ LÔ trước → pha B mới dọn từng lớp ⇒ thông báo "lớp khác
 *    còn chỗ" (máy chủ chỉ lấy lớp CÒN MỞ) không bao giờ gợi ý 1 lớp khác của cùng lô. Pha B gặp tạm dừng → DỪNG cả lô.
 */

export type CancelProgress = {
  classCode: string;
  enrolledAt: number;
  done: boolean;
  busy: boolean;
  /** số SV / người chờ dọn ĐƯỢC trong lượt này */
  removed: number;
  waitingRemoved: number;
  /** còn lại sau lượt này */
  remaining: number;
  waiting: number;
  /** chỗ đang giữ bởi lượt đăng ký dở dang (sĩ số − số đăng ký còn lại) */
  heldSeats: number;
  healed: boolean;
};

export type CancelStep = "continue" | "done" | "backoff" | "paused" | "failed" | "stop";
export type CancelLoopState = { busyTries: number };

export const INITIAL_CANCEL_LOOP: CancelLoopState = { busyTries: 0 };
export const BUSY_BACKOFF_MS = 3_000;
export const MAX_BUSY_TRIES = 10;

/** Mã lỗi "không chắc máy chủ đã làm gì" → tạm dừng (bấm Tiếp tục), không phải lỗi nghiệp vụ. */
const TRANSIENT = new Set(["BACKEND_TIMEOUT", "BACKEND_UNAVAILABLE", "HTTP_ERROR", "NETWORK", "SWEEP_ERROR"]);

export function nextCancelStep(
  state: CancelLoopState,
  res: ServiceResult<CancelProgress>,
  stopped = false,
): { step: CancelStep; state: CancelLoopState; message: string | null } {
  if (stopped) return { step: "stop", state, message: null };
  const reset = { busyTries: 0 };
  if (!res.ok) {
    if (TRANSIENT.has(res.code ?? "")) {
      const slow = res.code === "BACKEND_TIMEOUT";
      return {
        step: "paused",
        state: reset,
        message: slow
          ? "Máy chủ phản hồi chậm nên đã tạm dừng (máy chủ có thể vẫn đang dọn lớp). Chờ ít phút rồi bấm «Tiếp tục hủy»."
          : `${res.error} Đã tạm dừng — bấm «Tiếp tục hủy» để thử lại.`,
      };
    }
    return { step: "failed", state: reset, message: res.error };
  }
  const p = res.data;
  if (p.done) return { step: "done", state: reset, message: null };
  if (p.busy) {
    const tries = state.busyTries + 1;
    return tries >= MAX_BUSY_TRIES
      ? { step: "paused", state: reset, message: "Đang có người khác hủy lớp này (tab khác hoặc người khác) — chờ xong rồi tải lại trang." }
      : { step: "backoff", state: { busyTries: tries }, message: null };
  }
  if (p.removed + p.waitingRemoved > 0 || p.healed) return { step: "continue", state: reset, message: null };
  if (p.heldSeats > 0) {
    return {
      step: "paused",
      state: reset,
      message: `Còn ${p.heldSeats} chỗ đang được giữ bởi lượt đăng ký dở dang — bấm «Tiếp tục hủy» sau ít phút; sau 5 phút kể từ lúc hủy hệ thống tự thu hồi.`,
    };
  }
  return { step: "paused", state: reset, message: "Lượt vừa rồi chưa dọn thêm được — bấm «Tiếp tục hủy» để thử lại." };
}

export type DriveOptions = {
  sleep: (ms: number) => Promise<void>;
  onUpdate?: (progress: CancelProgress | null, step: CancelStep) => void;
  isStopped: () => boolean;
};

/** Gọi "dọn tiếp" tới khi xong / tạm dừng / lỗi / người dùng dừng. Gọi Dừng giữa 2 lượt (không cắt ngang 1 lượt). */
export async function driveCancel(
  callContinue: () => Promise<ServiceResult<CancelProgress>>,
  opts: DriveOptions,
): Promise<{ step: CancelStep; message: string | null; last: CancelProgress | null }> {
  let state = INITIAL_CANCEL_LOOP;
  let last: CancelProgress | null = null;
  for (;;) {
    if (opts.isStopped()) return { step: "stop", message: null, last };
    const res = await callContinue();
    if (res.ok) last = res.data;
    const next = nextCancelStep(state, res, opts.isStopped());
    state = next.state;
    opts.onUpdate?.(res.ok ? res.data : null, next.step);
    if (next.step === "continue") continue;
    if (next.step === "backoff") {
      await opts.sleep(BUSY_BACKOFF_MS);
      continue;
    }
    return { step: next.step, message: next.message, last };
  }
}

/* ═══════════════════════════ hủy hàng loạt ═══════════════════════════ */

export type BulkCandidate = {
  id: string;
  code: string;
  courseId: string;
  courseCode: string;
  courseName: string;
  enrolledCount: number;
  capacity: number;
  minToOpen: number;
  waitingCount: number;
  /** số lớp CÒN MỞ (kể cả lớp này) của cùng học phần trong học kỳ — để cảnh báo "hủy hết lớp của học phần" */
  siblingsOpen: number;
};

export type BulkWarning = { courseCode: string; courseName: string; classes: string[]; total: number; minToOpen: number };

/**
 * Tóm tắt lô đang chọn: số lớp, số SV bị hủy đăng ký + CẢNH BÁO khi đã chọn MỌI lớp còn mở của 1 học phần mà tổng SV của
 * các lớp đó ≥ tối thiểu (gộp lại đủ mở 1 lớp → "nên giữ 1 lớp" — vd. cặp IS2001-01/02 của seed).
 */
export function planBulk(candidates: BulkCandidate[], selectedIds: Iterable<string>) {
  const chosen = new Set(selectedIds);
  const picked = candidates.filter((c) => chosen.has(c.id));
  const byCourse = new Map<string, BulkCandidate[]>();
  for (const c of picked) byCourse.set(c.courseId, [...(byCourse.get(c.courseId) ?? []), c]);
  const warnings: BulkWarning[] = [];
  for (const group of byCourse.values()) {
    const first = group[0];
    if (group.length < first.siblingsOpen) continue; // còn ít nhất 1 lớp mở của học phần → SV có chỗ chuyển
    const total = group.reduce((n, c) => n + c.enrolledCount, 0);
    const minToOpen = Math.min(...group.map((c) => c.minToOpen));
    if (total > 0 && total >= minToOpen) {
      warnings.push({ courseCode: first.courseCode, courseName: first.courseName, classes: group.map((c) => c.code).sort(), total, minToOpen });
    }
  }
  return {
    count: picked.length,
    students: picked.reduce((n, c) => n + c.enrolledCount, 0),
    waiting: picked.reduce((n, c) => n + c.waitingCount, 0),
    warnings,
  };
}

export type BulkItem = { id: string; code: string; enrolledCount: number };
export type BulkOutcome =
  | { id: string; code: string; status: "cancelled"; removed: number }
  | { id: string; code: string; status: "skipped"; reason: string }
  | { id: string; code: string; status: "pending"; reason: string };
export type BulkPhase = { phase: "A" | "B"; index: number; total: number; code: string; removed?: number };

/**
 * Chạy lô 2 pha. Pha A: `callCancel` từng lớp (đổi trạng thái — lớp lỗi, vd. sĩ số vừa đổi `PREVIEW_STALE`, bị BỎ QUA kèm
 * lý do). Pha B: `driveCancel` từng lớp ĐÃ đổi trạng thái; 1 lớp tạm dừng / lỗi / người dùng dừng → DỪNG CẢ LÔ, các lớp chưa
 * dọn xong liệt kê là "còn dở" (đã hủy, chưa dọn — "Tiếp tục hủy" ở danh sách lọc «Đã hủy»).
 */
export async function driveBulkCancel(
  items: BulkItem[],
  opts: DriveOptions & {
    callCancel: (item: BulkItem) => Promise<ServiceResult<{ classCode: string; enrolledAt: number }>>;
    callContinue: (item: BulkItem) => Promise<ServiceResult<CancelProgress>>;
    onPhase?: (p: BulkPhase) => void;
  },
): Promise<{ outcomes: BulkOutcome[]; stopped: boolean; message: string | null }> {
  const outcomes: BulkOutcome[] = [];
  const flipped: BulkItem[] = [];
  for (const [i, item] of items.entries()) {
    if (opts.isStopped()) {
      // review L4: lớp CHƯA xử lý vẫn hiện trong bảng kết quả (không biến mất)
      for (const rest of items.slice(i)) outcomes.push({ id: rest.id, code: rest.code, status: "skipped", reason: "Đã dừng — chưa hủy." });
      break;
    }
    opts.onPhase?.({ phase: "A", index: i + 1, total: items.length, code: item.code });
    let res: ServiceResult<{ classCode: string; enrolledAt: number }>;
    try {
      res = await opts.callCancel(item);
    } catch {
      res = { ok: false, error: "Mất kết nối.", code: "NETWORK" };
    }
    if (res.ok) flipped.push(item);
    else if (TRANSIENT.has(res.code ?? ""))
      // review L4: hết giờ / mất kết nối → máy chủ CÓ THỂ đã đổi trạng thái — không ghi "bỏ qua" (sai), ghi "chưa rõ"
      outcomes.push({ id: item.id, code: item.code, status: "pending", reason: "Chưa rõ đã hủy hay chưa (máy chủ chậm / mất kết nối) — tải lại trang, xem lọc «Đã hủy»." });
    else outcomes.push({ id: item.id, code: item.code, status: "skipped", reason: res.error });
  }
  const pending = (from: number, reason: string) =>
    flipped.slice(from).map((it): BulkOutcome => ({ id: it.id, code: it.code, status: "pending", reason }));
  if (opts.isStopped()) return { outcomes: [...outcomes, ...pending(0, "Đã dừng trước khi dọn.")], stopped: true, message: null };

  for (const [i, item] of flipped.entries()) {
    let removed = 0;
    opts.onPhase?.({ phase: "B", index: i + 1, total: flipped.length, code: item.code, removed });
    const run = await driveCancel(
      async () => {
        try {
          return await opts.callContinue(item);
        } catch {
          return { ok: false, error: "Mất kết nối.", code: "NETWORK" };
        }
      },
      {
        sleep: opts.sleep,
        isStopped: opts.isStopped,
        onUpdate: (p, step) => {
          if (p) removed += p.removed;
          opts.onPhase?.({ phase: "B", index: i + 1, total: flipped.length, code: item.code, removed });
          opts.onUpdate?.(p, step);
        },
      },
    );
    if (run.step === "done") {
      outcomes.push({ id: item.id, code: item.code, status: "cancelled", removed });
      continue;
    }
    const reason = run.step === "stop" ? "Đã dừng giữa chừng." : (run.message ?? "Chưa dọn xong.");
    return { outcomes: [...outcomes, ...pending(i, reason)], stopped: true, message: run.step === "stop" ? null : run.message };
  }
  return { outcomes, stopped: false, message: null };
}
