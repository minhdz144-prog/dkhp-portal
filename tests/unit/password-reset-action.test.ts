import { beforeEach, describe, expect, it, vi } from "vitest";

/** 2 Server Action quên mật khẩu (T11.04): tắt tính năng, gửi lại mã không làm hỏng mã cũ, hết giờ chờ nói thật, mail gửi sau phản hồi. */

type Reply = { ok: true; data: unknown } | { ok: false; code: string; error: string };
const calls: { path: string; body: Record<string, unknown> }[] = [];
const replies: Reply[] = [];
const deferred: (() => Promise<void>)[] = [];

vi.mock("next/server", () => ({ after: (fn: () => Promise<void>) => void deferred.push(fn) }));
vi.mock("@/lib/api/server", () => ({
  apiSend: async (_method: string, path: string, body: Record<string, unknown>) => {
    calls.push({ path, body });
    const next = replies.shift();
    if (!next) throw new Error(`hết kịch bản: ${path}`);
    return next;
  },
}));

const { confirmPasswordResetAction, requestPasswordResetAction } = await import("@/server/actions/password-reset");
const { parseRequestIds, serializeRequestIds } = await import("@/lib/password-reset-url");

const A = "a".repeat(43);
const B = "b".repeat(43);
const C = "c".repeat(43);
const D = "d".repeat(43);
const INVALID: Reply = { ok: false, code: "RESET_INVALID", error: "Mã chưa đúng hoặc đã hết hạn." };
const form = (values: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.set(k, v);
  return f;
};
const good = { code: "12345678", newPassword: "MatKhauMoi9", confirmPassword: "MatKhauMoi9" };

beforeEach(() => {
  calls.length = replies.length = deferred.length = 0;
  vi.stubEnv("PASSWORD_RESET_ENABLED", "1");
});

describe("tắt tính năng (đúng cấu hình sẽ deploy)", () => {
  it.each(["", "0", "true"])("PASSWORD_RESET_ENABLED=%j → không gọi backend, nói thật là đang tắt", async (value) => {
    vi.stubEnv("PASSWORD_RESET_ENABLED", value);
    expect((await requestPasswordResetAction({}, form({ username: "2451010001" }))).error).toContain("đang tắt");
    expect((await confirmPasswordResetAction({}, form({ requestIds: A, ...good }))).error).toContain("đang tắt");
    expect(calls).toEqual([]);
  });
});

describe("bước 1", () => {
  it("mail gửi trong after() — SAU khi đã có kết quả, đúng mã yêu cầu vừa tạo", async () => {
    replies.push({ ok: true, data: { requestId: A } }, { ok: true, data: null });
    const state = await requestPasswordResetAction({}, form({ username: " 2451010001 " }));
    expect(state).toEqual({ ids: [A], username: "2451010001" });
    expect(calls.map((c) => c.path)).toEqual(["/auth/password-reset/request"]);
    expect(deferred).toHaveLength(1);
    await deferred[0]();
    expect(calls[1]).toEqual({ path: "/auth/password-reset/flush", body: { requestId: A } });
  });

  it("gửi lại: báo backend mã yêu cầu trước và GIỮ cả chuỗi (tối đa 3); mã yêu cầu rác bị bỏ", async () => {
    const sent = { ok: true, data: { requestId: D } } as const;
    replies.push(sent, sent, sent);
    expect(await requestPasswordResetAction({}, form({ username: "gv001", previous: `${C}~${B}` }))).toEqual({ ids: [D, C, B], username: "gv001" });
    expect(calls[0].body).toEqual({ username: "gv001", previous: C });
    expect((await requestPasswordResetAction({}, form({ username: "gv001", previous: `${C}~${B}~${A}` }))).ids).toEqual([D, C, B]);
    await requestPasswordResetAction({}, form({ username: "gv001", previous: "../x" }));
    expect(calls[2].body).toEqual({ username: "gv001", previous: null });
  });

  it("gửi lại bị chặn IP → vẫn ở bước 2 với chuỗi mã yêu cầu đang có", async () => {
    replies.push({ ok: false, code: "RATE_LIMITED", error: "Bạn thao tác quá nhiều lần." });
    expect(await requestPasswordResetAction({}, form({ username: "gv001", previous: `${B}~${A}` }))).toEqual({
      ids: [B, A],
      username: "gv001",
      error: "Bạn thao tác quá nhiều lần.",
    });
  });

  it("lỗi lạ của máy chủ không hiện nguyên văn", async () => {
    replies.push({ ok: false, code: "INTERNAL", error: "Traceback …" });
    expect((await requestPasswordResetAction({}, form({ username: "gv001" }))).error).not.toContain("Traceback");
  });
});

describe("bước 2", () => {
  it("mã thuộc yêu cầu TRƯỚC (2 lượt gửi lại liền nhau bị chặn / thư không đi) → thử lần lượt, mới nhất trước", async () => {
    replies.push(INVALID, INVALID, { ok: true, data: { changed: true } });
    expect(await confirmPasswordResetAction({}, form({ requestIds: `${C}~${B}~${A}`, ...good }))).toEqual({ done: true });
    expect(calls.map((c) => c.body.requestId)).toEqual([C, B, A]);
  });

  it("đúng ngay mã mới nhất → không gọi thêm", async () => {
    replies.push({ ok: true, data: { changed: true } });
    expect(await confirmPasswordResetAction({}, form({ requestIds: `${B}~${A}`, ...good }))).toEqual({ done: true });
    expect(calls).toHaveLength(1);
  });

  it("sai hết → 1 câu, giữ cả chuỗi cho lần sau (tắt JavaScript)", async () => {
    replies.push(INVALID, INVALID);
    expect(await confirmPasswordResetAction({}, form({ requestIds: `${B}~${A}`, ...good }))).toEqual({
      ids: [B, A],
      error: "Mã chưa đúng hoặc đã hết hạn.",
    });
  });

  it.each([
    ["RATE_LIMITED", "Chậm lại"],
    ["WEAK_PASSWORD", "Mật khẩu mới không được chứa ngày sinh của bạn."],
  ])("%s → KHÔNG thử mã yêu cầu trước", async (code, error) => {
    replies.push({ ok: false, code, error });
    const state = await confirmPasswordResetAction({}, form({ requestIds: `${B}~${A}`, ...good }));
    expect(state.error).toBe(error);
    expect(calls).toHaveLength(1);
    if (code === "WEAK_PASSWORD") expect(state.fieldErrors?.newPassword).toBe(error);
  });

  it("hết giờ chờ máy chủ → nói thật là chưa rõ (mật khẩu có thể ĐÃ đổi)", async () => {
    replies.push({ ok: false, code: "BACKEND_TIMEOUT", error: "x" });
    expect((await confirmPasswordResetAction({}, form({ requestIds: B, ...good }))).error).toMatch(/chưa rõ.*thử đăng nhập bằng mật khẩu mới/i);
  });

  it("sai hình dạng → không gọi backend (không ăn lượt thử)", async () => {
    const state = await confirmPasswordResetAction({}, form({ requestIds: B, ...good, code: "123", confirmPassword: "khac" }));
    expect(state.fieldErrors).toMatchObject({ code: "Mã gồm 8 chữ số trong thư." });
    expect((await confirmPasswordResetAction({}, form({ requestIds: "rác", ...good }))).error).toBe("Mã chưa đúng hoặc đã hết hạn.");
    expect(calls).toEqual([]);
  });

  it("dán mã có dấu cách vẫn nhận", async () => {
    replies.push({ ok: true, data: { changed: true } });
    await confirmPasswordResetAction({}, form({ requestIds: B, ...good, code: " 1234 5678 " }));
    expect(calls[0].body.code).toBe("12345678");
  });
});

describe("chuỗi mã yêu cầu (URL + ô ẩn)", () => {
  it("đi và về, tối đa 3", () => {
    expect(parseRequestIds(serializeRequestIds([C, B, A]))).toEqual([C, B, A]);
    expect(parseRequestIds(serializeRequestIds([B]))).toEqual([B]);
    expect(serializeRequestIds([D, C, B, A])).toBe(`${D}~${C}~${B}`);
    expect(parseRequestIds(`${D}~${C}~${B}~${A}`)).toEqual([D, C, B]);
  });

  it.each([null, "", "ngắn", `${A}<script>`, "javascript:alert(1)", `~${A}`])("chuỗi lạ %j → bỏ", (raw) => {
    expect(parseRequestIds(raw)).toEqual([]);
  });

  it("mã trước hỏng → chỉ giữ phần đứng trước nó", () => {
    expect(parseRequestIds(`${C}~rác~${A}`)).toEqual([C]);
  });
});
