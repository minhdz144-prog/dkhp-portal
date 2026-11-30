import type { AssistantEvent } from "./types";

/**
 * Đọc luồng NDJSON (1 sự kiện JSON / dòng) của `POST /api/tro-ly`. Mạng có thể cắt GIỮA dòng, giữa ký tự UTF-8 nhiều
 * byte → giải mã kiểu stream + tách theo "\n". Dòng hỏng / sự kiện lạ: bỏ qua (máy chủ mới hơn trình duyệt vẫn chạy).
 * Luồng KẾT THÚC mà chưa có `done`/`error` (mạng rớt, máy chủ chết giữa chừng — red team #4) → sự kiện lỗi
 * `AI_INTERRUPTED` có Thử lại, để giao diện không treo ở "đang trả lời".
 */

export const INTERRUPTED: AssistantEvent = {
  t: "error",
  code: "AI_INTERRUPTED",
  message: "Câu trả lời bị gián đoạn. Bạn thử lại nhé.",
  retry: true,
};

const isStr = (v: unknown): v is string => typeof v === "string";

export function parseEvent(line: string): AssistantEvent | null {
  let e: unknown;
  try {
    e = JSON.parse(line);
  } catch {
    return null;
  }
  if (!e || typeof e !== "object" || Array.isArray(e)) return null;
  const o = e as Record<string, unknown>;
  switch (o.t) {
    case "start":
      return isStr(o.conversationId) && isStr(o.messageId) && isStr(o.title) && typeof o.masked === "boolean" ? (o as AssistantEvent) : null;
    case "status":
      return o.phase === "tool" || o.phase === "writing" ? (o as AssistantEvent) : null;
    case "delta":
      return isStr(o.text) ? (o as AssistantEvent) : null;
    case "done":
      return isStr(o.messageId) && isStr(o.text) && Array.isArray(o.cards) && Array.isArray(o.sources) && typeof o.grounded === "boolean"
        ? (o as AssistantEvent)
        : null;
    case "error":
      return isStr(o.code) && isStr(o.message) && typeof o.retry === "boolean" ? (o as AssistantEvent) : null;
    default:
      return null;
  }
}

export async function* readNdjson(stream: ReadableStream<Uint8Array>): AsyncGenerator<AssistantEvent> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finished = false;
  const emit = function* (line: string) {
    const ev = line.trim() ? parseEvent(line) : null;
    if (ev) {
      if (ev.t === "done" || ev.t === "error") finished = true;
      yield ev;
    }
  };
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let nl: number;
      while ((nl = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        yield* emit(line);
      }
    }
    buffer += decoder.decode();
    if (buffer) yield* emit(buffer);
  } finally {
    reader.releaseLock();
  }
  if (!finished) yield INTERRUPTED;
}
