/**
 * Kiểu dữ liệu Trợ lý AI phía giao diện (Gđ 10) — khớp hợp đồng sự kiện NDJSON của backend
 * (`backend/app/assistant/schemas.py` `EVENT_KEYS`, tệp mẫu chung `backend/tests/assistant/fixtures/events.ndjson`).
 */

export type AssistantRule = { classCode: string; ok: boolean; violations: { code: string; message: string }[] };

/** Thẻ "Dữ liệu đã dùng" — dựng ở MÁY CHỦ từ kết quả công cụ (không phải chữ của model). */
export type AssistantCard = { tool: string; title: string; href: string; at: string; summary: string; rule?: AssistantRule };

export type AssistantSource = { title: string; href: string; date: string };

export type AssistantEvent =
  | { t: "start"; conversationId: string; messageId: string; title: string; masked: boolean }
  | { t: "status"; phase: "tool" | "writing"; tool?: string }
  | { t: "delta"; text: string }
  | { t: "done"; messageId: string; text: string; cards: AssistantCard[]; sources: AssistantSource[]; grounded: boolean }
  | { t: "error"; code: string; message: string; retry: boolean };

export type AssistantStatus = {
  enabled: boolean;
  consent: { granted: boolean; version: string | null; current: string };
  quota: { usedToday: number; perDay: number; globalExhausted: boolean };
};

export type AssistantRating = { value: 1 | -1; reason: "wrong_data" | "off_topic" | "unclear" | null } | null;

export type StoredMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
  masked?: boolean;
  status?: "streaming" | "done" | "error" | "stopped";
  errorCode?: string;
  cards?: AssistantCard[];
  sources?: AssistantSource[];
  grounded?: boolean;
  rating?: AssistantRating;
};

export type Conversation = { id: string; title: string; updatedAt: string; messages: StoredMessage[] };

export type ConversationSummary = { id: string; title: string; updatedAt: string; turns: number };
