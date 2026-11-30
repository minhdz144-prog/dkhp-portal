import type { ServiceResult } from "@/types/result";

/**
 * VÒNG LẶP GHI KẾT QUẢ (Gđ 12) — trình duyệt của PĐT gọi lần lượt từng lô (mỗi lô ≤ 12 s ở máy chủ, 1 người ghi + khóa thuê).
 * Quy tắc an toàn (red team RT5):
 *  - HẾT GIỜ phía Next (60 s) / lỗi mạng → TẠM DỪNG, KHÔNG tự gọi lại: máy chủ có thể vẫn đang ghi lô đó → gọi tiếp = 2 người ghi
 *    giành khóa (khóa vẫn chặn được, nhưng tốn lượt). PĐT bấm "Tiếp tục ghi" khi đã chắc.
 *  - `busy` (đang ghi ở tab/người khác) → dừng, báo rõ.
 *  - Lô không tiến bước nào (không lớp nào ghi, không SV nào xong): lần 1 lùi 5 s rồi thử lại; 2 lô liền → dừng (lớp lỗi cần
 *    người xem).
 * Thuần (không React) → vitest kiểm cả bộ điều khiển (`driveApply`), không chỉ hàm quyết định.
 */

export type ApplyProgress = {
  status: string;
  done: boolean;
  busy: boolean;
  stalled: boolean;
  /** số SV ĐÁNH DẤU xong trong lô này */
  written: number;
  /** số BƯỚC của lô (ghi 1 lớp / đánh dấu 1 SV) — lô dừng giữa 1 SV nhiều lớp vẫn là có tiến (review L9) */
  steps?: number;
  applied: number;
  total: number;
  failedStudents: number;
};

export type LoopState = { idle: number; stopRequested: boolean };
export type Step = "continue" | "done" | "paused" | "busy" | "backoff" | "stop";

export const INITIAL_LOOP: LoopState = { idle: 0, stopRequested: false };
export const BACKOFF_MS = 5_000;

export function nextStep(state: LoopState, res: ServiceResult<ApplyProgress>): { step: Step; state: LoopState; message: string | null } {
  if (state.stopRequested) return { step: "stop", state, message: null };
  const reset = { ...state, idle: 0 };
  if (!res.ok) {
    const slow = res.code === "BACKEND_TIMEOUT";
    return {
      step: "paused",
      state: reset,
      message: slow
        ? "Máy chủ phản hồi chậm nên đã tạm dừng (máy chủ có thể vẫn đang ghi lô vừa rồi). Chờ ít phút rồi bấm “Tiếp tục ghi”."
        : `${res.error} Đã tạm dừng — bấm “Tiếp tục ghi” để thử lại.`,
    };
  }
  const p = res.data;
  if (p.done) return { step: "done", state: reset, message: null };
  if (p.busy) return { step: "busy", state: reset, message: "Đang ghi ở nơi khác (tab khác hoặc người khác) — chờ xong rồi tải lại trang." };
  if (p.written > 0 || (p.steps ?? 0) > 0) return { step: "continue", state: reset, message: null };
  const idle = state.idle + 1;
  return idle >= 2
    ? {
        step: "paused",
        state: reset,
        message: "Hai lô liền không ghi thêm được sinh viên nào — đã tạm dừng. Xem lớp không ghi được rồi bấm “Tiếp tục ghi”.",
      }
    : { step: "backoff", state: { ...state, idle }, message: null };
}

/** Chạy lô liên tiếp tới khi xong / tạm dừng / bận / người dùng dừng. Trả bước cuối + câu báo (nếu có). */
export async function driveApply(
  apply: () => Promise<ServiceResult<ApplyProgress>>,
  opts: {
    sleep: (ms: number) => Promise<void>;
    onUpdate: (progress: ApplyProgress | null, step: Step) => void;
    isStopped: () => boolean;
  },
): Promise<{ step: Step; message: string | null }> {
  let state = INITIAL_LOOP;
  for (;;) {
    if (opts.isStopped()) return { step: "stop", message: null };
    const res = await apply();
    const next = nextStep({ ...state, stopRequested: opts.isStopped() }, res);
    state = next.state;
    opts.onUpdate(res.ok ? res.data : null, next.step);
    if (next.step === "continue") continue;
    if (next.step === "backoff") {
      await opts.sleep(BACKOFF_MS);
      continue;
    }
    return { step: next.step, message: next.message };
  }
}
