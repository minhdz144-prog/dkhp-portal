import { describe, expect, it } from "vitest";

import { driveApply, INITIAL_LOOP, nextStep, type ApplyProgress } from "@/lib/preference/apply-loop";
import type { ServiceResult } from "@/types/result";

const prog = (over: Partial<ApplyProgress> = {}): ServiceResult<ApplyProgress> => ({
  ok: true,
  data: { status: "applying", done: false, busy: false, stalled: false, written: 3, applied: 3, total: 10, failedStudents: 0, ...over },
});
const timeout: ServiceResult<ApplyProgress> = { ok: false, error: "chậm", code: "BACKEND_TIMEOUT" };

/** Chạy `driveApply` với chuỗi phản hồi dựng sẵn; đếm số lần gọi lô + tổng thời gian "ngủ". */
async function drive(responses: ServiceResult<ApplyProgress>[], stopAfter = Infinity) {
  let calls = 0;
  let slept = 0;
  const out = await driveApply(
    async () => responses[Math.min(calls++, responses.length - 1)],
    { sleep: async (ms) => void (slept += ms), onUpdate: () => {}, isStopped: () => calls >= stopAfter },
  );
  return { ...out, calls, slept };
}

describe("vòng lặp ghi lô (trình duyệt điều khiển, mỗi lô ≤ 12 s ở máy chủ)", () => {
  it("nextStep: xong → done · đang có người ghi → busy · có tiến → continue (đặt lại đếm không tiến)", () => {
    expect(nextStep(INITIAL_LOOP, prog({ done: true })).step).toBe("done");
    expect(nextStep(INITIAL_LOOP, prog({ busy: true, written: 0 })).step).toBe("busy");
    const s = nextStep({ ...INITIAL_LOOP, idle: 1 }, prog());
    expect(s.step).toBe("continue");
    expect(s.state.idle).toBe(0);
    expect(nextStep({ ...INITIAL_LOOP, stopRequested: true }, prog()).step).toBe("stop");
  });

  it("HẾT GIỜ phía Next → paused, KHÔNG gọi lại (máy chủ có thể vẫn đang ghi → nhân người ghi)", async () => {
    expect(nextStep(INITIAL_LOOP, timeout).step).toBe("paused");
    const r = await drive([prog(), timeout, prog()]);
    expect(r.step).toBe("paused");
    expect(r.calls).toBe(2);
    expect(r.message).toMatch(/Tiếp tục ghi/);
  });

  it("không tiến: lần 1 → lùi 5 s rồi thử lại; 2 lô liền → dừng (paused)", async () => {
    const zero = prog({ written: 0 });
    expect(nextStep(INITIAL_LOOP, zero).step).toBe("backoff");
    expect(nextStep({ ...INITIAL_LOOP, idle: 1 }, zero).step).toBe("paused");
    const r = await drive([zero, zero, prog()]);
    expect(r).toMatchObject({ step: "paused", calls: 2, slept: 5_000 });
    const recovered = await drive([zero, prog(), prog({ done: true })]);
    expect(recovered).toMatchObject({ step: "done", calls: 3, slept: 5_000 });
    // review L9: lô dừng GIỮA 1 SV nhiều lớp → chưa SV nào xong trọn (written 0) nhưng VẪN tiến (steps > 0) → không lùi/dừng
    expect(nextStep({ ...INITIAL_LOOP, idle: 1 }, prog({ written: 0, steps: 4 })).step).toBe("continue");
    expect(await drive([prog({ written: 0, steps: 3 }), prog({ written: 0, steps: 2 }), prog({ done: true })])).toMatchObject({ step: "done", slept: 0 });
  });

  it("ghi tới xong thì dừng; đang có người ghi khác → dừng ngay; người dùng bấm Tạm dừng → stop", async () => {
    expect(await drive([prog(), prog(), prog({ done: true })])).toMatchObject({ step: "done", calls: 3 });
    expect(await drive([prog({ busy: true, written: 0 })])).toMatchObject({ step: "busy", calls: 1 });
    expect(await drive([prog(), prog(), prog()], 2)).toMatchObject({ step: "stop", calls: 2 });
  });
});
