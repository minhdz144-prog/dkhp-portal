import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { parseEvent, readNdjson } from "@/lib/assistant/ndjson";
import type { AssistantEvent } from "@/lib/assistant/types";

/** Luồng từ các mảnh byte bất kỳ (mô phỏng mạng cắt giữa dòng, giữa ký tự UTF-8 nhiều byte). */
function streamOf(...chunks: (string | Uint8Array)[]): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const c of chunks) controller.enqueue(typeof c === "string" ? enc.encode(c) : c);
      controller.close();
    },
  });
}

async function all(stream: ReadableStream<Uint8Array>): Promise<AssistantEvent[]> {
  const out: AssistantEvent[] = [];
  for await (const e of readNdjson(stream)) out.push(e);
  return out;
}

const DONE = '{"t":"done","messageId":"m1","text":"xong","cards":[],"sources":[],"grounded":true}\n';

describe("readNdjson", () => {
  it("dòng cắt đôi qua 2 mảnh (cả giữa ký tự tiếng Việt nhiều byte)", async () => {
    const bytes = new TextEncoder().encode('{"t":"delta","text":"Chào bạn"}\n');
    const cut = bytes.indexOf(0xe1) + 1; // giữa chữ "à"
    const events = await all(streamOf(bytes.slice(0, cut), bytes.slice(cut), DONE));
    expect(events[0]).toEqual({ t: "delta", text: "Chào bạn" });
    expect(events[1].t).toBe("done");
  });

  it("nhiều dòng trong 1 mảnh, bỏ dòng hỏng và sự kiện lạ", async () => {
    const events = await all(streamOf('{"t":"delta","text":"a"}\n{hỏng\n{"t":"la"}\n\n{"t":"delta","text":"b"}\n' + DONE));
    expect(events.map((e) => (e.t === "delta" ? e.text : e.t))).toEqual(["a", "b", "done"]);
  });

  it("luồng kết thúc mà chưa có done/error → lỗi gián đoạn (có Thử lại)", async () => {
    const events = await all(streamOf('{"t":"start","conversationId":"c","messageId":"m","title":"t","masked":false}\n{"t":"delta","text":"dở"}\n'));
    expect(events.at(-1)).toMatchObject({ t: "error", code: "AI_INTERRUPTED", retry: true });
  });

  it("dòng cuối không có xuống dòng vẫn được đọc", async () => {
    const events = await all(streamOf(DONE.trimEnd()));
    expect(events).toHaveLength(1);
    expect(events[0].t).toBe("done");
  });

  it("đọc đúng tệp mẫu CHUNG với backend (backend/tests/assistant/fixtures/events.ndjson)", async () => {
    const text = readFileSync("backend/tests/assistant/fixtures/events.ndjson", "utf8");
    const events = await all(streamOf(text));
    expect(new Set(events.map((e) => e.t))).toEqual(new Set(["start", "status", "delta", "done", "error"]));
    const done = events.find((e) => e.t === "done");
    expect(done && done.t === "done" && done.cards[0].href).toBe("/sinh-vien/chuong-trinh");
  });
});

describe("parseEvent — kiểm hình dạng", () => {
  it("thiếu trường bắt buộc → null", () => {
    expect(parseEvent('{"t":"delta"}')).toBeNull();
    expect(parseEvent('{"t":"done","messageId":"m","text":"x"}')).toBeNull();
    expect(parseEvent('{"t":"status","phase":"khac"}')).toBeNull();
    expect(parseEvent("[]")).toBeNull();
  });
});
