import { describe, expect, it } from "vitest";

import {
  BUSY_BACKOFF_MS,
  driveBulkCancel,
  driveCancel,
  INITIAL_CANCEL_LOOP,
  MAX_BUSY_TRIES,
  nextCancelStep,
  planBulk,
  type BulkCandidate,
  type BulkItem,
  type CancelProgress,
} from "@/lib/class-cancel/cancel-loop";
import type { ServiceResult } from "@/types/result";

const prog = (over: Partial<CancelProgress> = {}): ServiceResult<CancelProgress> => ({
  ok: true,
  data: {
    classCode: "SE3005-01",
    enrolledAt: 10,
    done: false,
    busy: false,
    removed: 3,
    waitingRemoved: 0,
    remaining: 7,
    waiting: 0,
    heldSeats: 0,
    healed: false,
    ...over,
  },
});
const timeout: ServiceResult<CancelProgress> = { ok: false, error: "chậm", code: "BACKEND_TIMEOUT" };

async function drive(responses: ServiceResult<CancelProgress>[], stopAfter = Infinity) {
  let calls = 0;
  let slept = 0;
  // chốt 100 lượt: vòng lặp không dừng (vd. tự gọi lại khi hết giờ) phải ĐỎ chứ không treo vitest
  const out = await driveCancel(async () => {
    if (calls > 100) throw new Error("vòng lặp không dừng");
    return responses[Math.min(calls++, responses.length - 1)];
  }, {
    sleep: async (ms) => void (slept += ms),
    isStopped: () => calls >= stopAfter,
  });
  return { ...out, calls, slept };
}

describe("U1 — vòng lặp dọn 1 lớp (mỗi lượt ≤ 10 s ở máy chủ)", () => {
  it("xong → done · có tiến (SV / người chờ / thu hồi chỗ rò) → continue", () => {
    expect(nextCancelStep(INITIAL_CANCEL_LOOP, prog({ done: true })).step).toBe("done");
    expect(nextCancelStep(INITIAL_CANCEL_LOOP, prog()).step).toBe("continue");
    expect(nextCancelStep(INITIAL_CANCEL_LOOP, prog({ removed: 0, waitingRemoved: 1 })).step).toBe("continue");
    expect(nextCancelStep(INITIAL_CANCEL_LOOP, prog({ removed: 0, healed: true })).step).toBe("continue");
    expect(nextCancelStep(INITIAL_CANCEL_LOOP, prog(), true).step).toBe("stop");
  });

  it("HẾT GIỜ phía Next / mất kết nối → TẠM DỪNG, KHÔNG gọi lại", async () => {
    expect(nextCancelStep(INITIAL_CANCEL_LOOP, timeout).step).toBe("paused");
    expect(nextCancelStep(INITIAL_CANCEL_LOOP, { ok: false, error: "x", code: "NETWORK" }).step).toBe("paused");
    const r = await drive([prog(), timeout, prog({ done: true })]);
    expect(r).toMatchObject({ step: "paused", calls: 2 });
    expect(r.message).toMatch(/Tiếp tục hủy/);
  });

  it("mã nghiệp vụ → failed với câu của máy chủ", async () => {
    const r = await drive([{ ok: false, error: "Lớp SE3005-01 chưa bị hủy.", code: "NOT_CANCELLED" }]);
    expect(r).toMatchObject({ step: "failed", calls: 1, message: "Lớp SE3005-01 chưa bị hủy." });
  });

  it("busy → lùi 3 s rồi thử lại; 10 lần liền → tạm dừng 'người khác đang hủy'", async () => {
    const busy = prog({ busy: true, removed: 0 });
    expect(nextCancelStep(INITIAL_CANCEL_LOOP, busy).step).toBe("backoff");
    const recovered = await drive([busy, busy, prog({ done: true })]);
    expect(recovered).toMatchObject({ step: "done", calls: 3, slept: 2 * BUSY_BACKOFF_MS });
    const stuck = await drive([busy]);
    expect(stuck).toMatchObject({ step: "paused", calls: MAX_BUSY_TRIES, slept: (MAX_BUSY_TRIES - 1) * BUSY_BACKOFF_MS });
    expect(stuck.message).toMatch(/người khác/);
  });

  it("không tiến mà còn chỗ giữ (lượt đăng ký dở dang) → tạm dừng kèm số chỗ + '5 phút'", async () => {
    const held = prog({ removed: 0, remaining: 0, heldSeats: 2 });
    const s = nextCancelStep(INITIAL_CANCEL_LOOP, held);
    expect(s.step).toBe("paused");
    expect(s.message).toMatch(/Còn 2 chỗ.*5 phút/);
    expect(await drive([prog(), held])).toMatchObject({ step: "paused", calls: 2 });
  });

  it("Dừng → không gọi thêm lượt nào", async () => {
    expect(await drive([prog(), prog(), prog()], 2)).toMatchObject({ step: "stop", calls: 2 });
  });
});

const cand = (id: string, courseId: string, enrolled: number, over: Partial<BulkCandidate> = {}): BulkCandidate => ({
  id,
  code: `${courseId}-${id}`,
  courseId,
  courseCode: courseId,
  courseName: `Học phần ${courseId}`,
  enrolledCount: enrolled,
  capacity: 40,
  minToOpen: 15,
  waitingCount: 0,
  siblingsOpen: 2,
  ...over,
});

describe("U3 — kế hoạch hủy hàng loạt", () => {
  const pair = [cand("01", "IS2001", 8), cand("02", "IS2001", 14)];
  const single = cand("01", "SE3007", 9, { siblingsOpen: 3 });

  it("tóm tắt k lớp · n SV", () => {
    const all = [...pair, single].map((c, i) => ({ ...c, id: `c${i}` }));
    expect(planBulk(all, [])).toMatchObject({ count: 0, students: 0, warnings: [] }); // mặc định KHÔNG chọn
    expect(planBulk(all, ["c0", "c2"])).toMatchObject({ count: 2, students: 17, warnings: [] });
  });

  it("chọn MỌI lớp còn mở của 1 học phần mà tổng SV ≥ tối thiểu → cảnh báo 'nên giữ 1 lớp'", () => {
    const ids = pair.map((c, i) => ({ ...c, id: `p${i}` }));
    const all = planBulk(ids, ["p0", "p1"]);
    expect(all.warnings).toEqual([{ courseCode: "IS2001", courseName: "Học phần IS2001", classes: ["IS2001-01", "IS2001-02"], total: 22, minToOpen: 15 }]);
    expect(planBulk(ids, ["p0"]).warnings).toEqual([]); // còn 1 lớp mở → SV có chỗ chuyển
    const few = ids.map((c) => ({ ...c, enrolledCount: 3 }));
    expect(planBulk(few, ["p0", "p1"]).warnings).toEqual([]); // gộp lại vẫn dưới tối thiểu → hủy hết là đúng
  });
});

describe("U2 — hủy hàng loạt 2 pha", () => {
  const items: BulkItem[] = [
    { id: "a", code: "AA1001-01", enrolledCount: 0 },
    { id: "b", code: "BB1001-01", enrolledCount: 2 },
    { id: "c", code: "CC1001-01", enrolledCount: 1 },
  ];

  it("pha A đổi trạng thái HẾT lô trước khi pha B dọn lớp nào; lớp lỗi ở pha A → bỏ qua kèm lý do", async () => {
    const log: string[] = [];
    const out = await driveBulkCancel(items, {
      sleep: async () => {},
      isStopped: () => false,
      callCancel: async (it) => {
        log.push(`A:${it.id}`);
        return it.id === "b" ? { ok: false, error: "Sĩ số lớp đã thay đổi.", code: "PREVIEW_STALE" } : { ok: true, data: { classCode: it.code, enrolledAt: it.enrolledCount } };
      },
      callContinue: async (it) => {
        log.push(`B:${it.id}`);
        return prog({ classCode: it.code, done: true, removed: it.enrolledCount });
      },
    });
    expect(log).toEqual(["A:a", "A:b", "A:c", "B:a", "B:c"]);
    expect(out.stopped).toBe(false);
    expect(out.outcomes).toEqual([
      { id: "b", code: "BB1001-01", status: "skipped", reason: "Sĩ số lớp đã thay đổi." },
      { id: "a", code: "AA1001-01", status: "cancelled", removed: 0 },
      { id: "c", code: "CC1001-01", status: "cancelled", removed: 1 },
    ]);
  });

  it("pha A hết giờ → 'còn dở / chưa rõ' (không ghi 'bỏ qua'); bấm Dừng ở pha A → lớp chưa xử lý vẫn có trong kết quả", async () => {
    let stop = false;
    const out = await driveBulkCancel(items, {
      sleep: async () => {},
      isStopped: () => stop,
      callCancel: async (it) => {
        if (it.id === "b") {
          stop = true; // người dùng bấm Dừng trong lúc lớp b đang gửi
          return { ok: false, error: "chậm", code: "BACKEND_TIMEOUT" };
        }
        return { ok: true, data: { classCode: it.code, enrolledAt: it.enrolledCount } };
      },
      callContinue: async () => prog({ done: true }),
    });
    expect(out.stopped).toBe(true);
    expect(out.outcomes.map((o) => [o.code, o.status])).toEqual([
      ["BB1001-01", "pending"],
      ["CC1001-01", "skipped"],
      ["AA1001-01", "pending"],
    ]);
    expect(out.outcomes[0]).toMatchObject({ reason: expect.stringMatching(/Chưa rõ/) });
  });

  it("pha B tạm dừng ở 1 lớp → DỪNG CẢ LÔ, liệt kê lớp còn dở (không nhảy sang lớp kế)", async () => {
    const calls: string[] = [];
    const out = await driveBulkCancel(items, {
      sleep: async () => {},
      isStopped: () => false,
      callCancel: async (it) => ({ ok: true, data: { classCode: it.code, enrolledAt: it.enrolledCount } }),
      callContinue: async (it) => {
        calls.push(it.id);
        if (calls.length > 100) throw new Error("vòng lặp không dừng");
        return it.id === "b" ? timeout : prog({ done: true, removed: 0 });
      },
    });
    expect(calls).toEqual(["a", "b"]);
    expect(out.stopped).toBe(true);
    expect(out.outcomes.map((o) => [o.code, o.status])).toEqual([
      ["AA1001-01", "cancelled"],
      ["BB1001-01", "pending"],
      ["CC1001-01", "pending"],
    ]);
    expect(out.message).toMatch(/Tiếp tục hủy/);
  });
});
