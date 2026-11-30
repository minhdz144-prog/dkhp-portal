import { describe, expect, it } from "vitest";

import { createAssistantStore } from "@/components/features/assistant/assistant-store";

const START = '{"t":"start","conversationId":"c1","messageId":"m1","title":"hỏi","masked":false}\n';
const DONE = '{"t":"done","messageId":"m1","text":"Xong **rồi**","cards":[{"tool":"get_grades","title":"Kết quả học tập","href":"/sinh-vien/ket-qua","at":"10:00 21/11/2026","summary":"GPA"}],"sources":[],"grounded":true}\n';

type Call = { body: { text: string; clientId: string; conversationId?: string }; signal: AbortSignal };

/** fetch giả: mỗi lần gọi lấy 1 "kịch bản" → Response NDJSON (có thể treo tới khi bị hủy) hoặc JSON từ chối. */
function fakeFetch(scripts: ((signal: AbortSignal) => Response)[]) {
  const calls: Call[] = [];
  const fn = async (_url: string, init: RequestInit) => {
    const signal = init.signal as AbortSignal;
    calls.push({ body: JSON.parse(String(init.body)), signal });
    const next = scripts.shift();
    if (!next) throw new Error("hết kịch bản");
    return next(signal);
  };
  return { fn: fn as unknown as typeof fetch, calls };
}

function ndjson(lines: string[], { hang = false } = {}) {
  return (signal: AbortSignal) => {
    const enc = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const l of lines) controller.enqueue(enc.encode(l));
        if (!hang) controller.close();
        else signal.addEventListener("abort", () => controller.error(new DOMException("aborted", "AbortError")));
      },
    });
    return new Response(body, { status: 200, headers: { "content-type": "application/x-ndjson; charset=utf-8" } });
  };
}

function refusal(status: number, code: string, error: string) {
  return () => new Response(JSON.stringify({ ok: false, code, error }), { status, headers: { "content-type": "application/json" } });
}

const settle = () => new Promise((r) => setTimeout(r, 0));

describe("assistant-store", () => {
  it("gửi → start/delta/done: chữ chảy rồi được THAY bằng done.text đã lọc", async () => {
    const f = fakeFetch([ndjson([START, '{"t":"status","phase":"writing"}\n', '{"t":"delta","text":"Xo"}\n', DONE])]);
    const store = createAssistantStore({ fetch: f.fn });
    store.bind("u1");
    await store.send("  hỏi  ");
    const s = store.getSnapshot();
    expect(f.calls[0].body).toMatchObject({ text: "hỏi" });
    expect(f.calls[0].body.clientId).toMatch(/^[0-9a-f-]{36}$/);
    expect(s.conversationId).toBe("c1");
    expect(s.running).toBe(false);
    expect(s.messages.map((m) => [m.role, m.status, m.text])).toEqual([
      ["user", "done", "hỏi"],
      ["assistant", "done", "Xong **rồi**"],
    ]);
    expect(s.messages[1].cards?.[0].href).toBe("/sinh-vien/ket-qua");
    expect(s.announce).toContain("Xong");
  });

  it("câu sau gửi kèm conversationId của cuộc đang mở", async () => {
    const f = fakeFetch([ndjson([START, DONE]), ndjson([START, DONE])]);
    const store = createAssistantStore({ fetch: f.fn });
    store.bind("u1");
    await store.send("một");
    await store.send("hai");
    expect(f.calls[1].body.conversationId).toBe("c1");
  });

  it("Dừng giữa chừng: hủy fetch, giữ phần đã có, nhãn Đã dừng", async () => {
    const f = fakeFetch([ndjson([START, '{"t":"delta","text":"Phần dở"}\n'], { hang: true })]);
    const store = createAssistantStore({ fetch: f.fn });
    store.bind("u1");
    const sending = store.send("hỏi");
    await settle();
    expect(store.getSnapshot().running).toBe(true);
    store.stop();
    await sending;
    const s = store.getSnapshot();
    expect(f.calls[0].signal.aborted).toBe(true);
    expect(s.running).toBe(false);
    expect(s.messages[1]).toMatchObject({ status: "stopped", text: "Phần dở" });
  });

  it("Dừng rồi hỏi NGAY mà máy chủ chưa kịp nhả khóa (409 AI_BUSY) → tự thử lại, không báo lỗi", async () => {
    const f = fakeFetch([
      ndjson([START, '{"t":"delta","text":"dở"}\n'], { hang: true }),
      refusal(409, "AI_BUSY", "Trợ lý đang trả lời câu trước của bạn."),
      ndjson([START, DONE]),
    ]);
    const store = createAssistantStore({ fetch: f.fn });
    store.bind("u1");
    const first = store.send("câu 1");
    await settle();
    store.stop();
    await first;
    await store.send("câu 2");
    expect(f.calls).toHaveLength(3);
    expect(f.calls[2].body.text).toBe("câu 2");
    expect(store.getSnapshot().messages.at(-1)).toMatchObject({ status: "done" });
  }, 10_000);

  it("AI_BUSY KHÔNG sau Dừng → báo ngay, không thử lại", async () => {
    const f = fakeFetch([refusal(409, "AI_BUSY", "Trợ lý đang trả lời câu trước của bạn.")]);
    const store = createAssistantStore({ fetch: f.fn });
    store.bind("u1");
    await store.send("câu");
    expect(f.calls).toHaveLength(1);
    expect(store.getSnapshot().messages.at(-1)).toMatchObject({ status: "error", errorCode: "AI_BUSY" });
  });

  it("lỗi có Thử lại → retry gửi lại đúng câu hỏi với clientId MỚI", async () => {
    const f = fakeFetch([
      ndjson([START, '{"t":"error","code":"AI_UNAVAILABLE","message":"Trợ lý tạm thời không phản hồi.","retry":true}\n']),
      ndjson([START, DONE]),
    ]);
    const store = createAssistantStore({ fetch: f.fn });
    store.bind("u1");
    await store.send("hỏi lại");
    const failed = store.getSnapshot().messages[1];
    expect(failed).toMatchObject({ status: "error", errorMessage: "Trợ lý tạm thời không phản hồi.", retry: true });
    await store.retry(failed.id);
    expect(f.calls[1].body.text).toBe("hỏi lại");
    expect(f.calls[1].body.clientId).not.toBe(f.calls[0].body.clientId);
    expect(store.getSnapshot().messages.at(-1)?.status).toBe("done");
  });

  it("bị từ chối trước khi mở luồng (JSON) → hiện câu của máy chủ, không Thử lại", async () => {
    const f = fakeFetch([refusal(409, "AI_BUSY", "Trợ lý đang trả lời câu trước của bạn.")]);
    const store = createAssistantStore({ fetch: f.fn });
    store.bind("u1");
    await store.send("hỏi");
    expect(store.getSnapshot().messages[1]).toMatchObject({ status: "error", errorCode: "AI_BUSY", retry: false });
  });

  it("chưa đồng ý (403 AI_CONSENT_REQUIRED) → đánh dấu cần đồng ý lại", async () => {
    const f = fakeFetch([refusal(403, "AI_CONSENT_REQUIRED", "Bạn cần đồng ý…")]);
    const store = createAssistantStore({ fetch: f.fn });
    store.bind("u1");
    store.setStatus({ enabled: true, consent: { granted: true, version: "v1", current: "v1" }, quota: { usedToday: 0, perDay: 30, globalExhausted: false } });
    await store.send("hỏi");
    expect(store.getSnapshot().status?.consent.granted).toBe(false);
  });

  it("ĐỔI NGƯỜI (bind người khác) khi đang chạy → hủy luồng + xóa sạch (red team #2)", async () => {
    const f = fakeFetch([ndjson([START, '{"t":"delta","text":"điểm của A"}\n'], { hang: true })]);
    const store = createAssistantStore({ fetch: f.fn });
    store.bind("userA");
    const sending = store.send("điểm của mình?");
    await settle();
    store.bind("userB");
    await sending;
    const s = store.getSnapshot();
    expect(f.calls[0].signal.aborted).toBe(true);
    expect(s.userId).toBe("userB");
    expect(s.messages).toEqual([]);
    expect(s.conversationId).toBeNull();
    expect(JSON.stringify(s)).not.toContain("điểm của A");
  });

  it("bind cùng người → giữ nguyên; reset() trước đăng xuất → xóa sạch", async () => {
    const f = fakeFetch([ndjson([START, DONE])]);
    const store = createAssistantStore({ fetch: f.fn });
    store.bind("u1");
    await store.send("hỏi");
    store.bind("u1");
    expect(store.getSnapshot().messages).toHaveLength(2);
    store.reset();
    expect(store.getSnapshot()).toMatchObject({ userId: null, messages: [], conversationId: null });
  });

  it("đã che số → dòng báo; quá 2.000 ký tự → chặn, không gửi", async () => {
    const f = fakeFetch([ndjson([START.replace('"masked":false', '"masked":true'), DONE])]);
    const store = createAssistantStore({ fetch: f.fn });
    store.bind("u1");
    await store.send("SĐT 0901234567");
    expect(store.getSnapshot().notice).toBe("Đã che dãy số dài trước khi gửi.");
    await store.send("x".repeat(2001));
    expect(f.calls).toHaveLength(1);
    expect(store.getSnapshot().notice).toMatch(/2\.000 ký tự/);
  });

  it("mở cuộc đã lưu → hiện tin, câu sau gửi vào cuộc đó", async () => {
    const f = fakeFetch([ndjson([START.replace("c1", "c9"), DONE])]);
    const store = createAssistantStore({ fetch: f.fn });
    store.bind("u1");
    store.open({ id: "c9", title: "cũ", updatedAt: "", messages: [{ id: "u", role: "user", text: "câu cũ" }, { id: "a", role: "assistant", text: "đáp cũ", status: "done" }] });
    expect(store.getSnapshot().messages.map((m) => m.text)).toEqual(["câu cũ", "đáp cũ"]);
    await store.send("câu mới");
    expect(f.calls[0].body.conversationId).toBe("c9");
  });
});
