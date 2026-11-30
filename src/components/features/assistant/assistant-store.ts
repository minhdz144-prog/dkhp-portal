"use client";

import { useSyncExternalStore } from "react";
import { readNdjson } from "@/lib/assistant/ndjson";
import { MAX_QUESTION_CHARS, TOOL_PHASE_LABEL, WRITING_LABEL } from "@/lib/assistant/suggestions";
import type { AssistantCard, AssistantRating, AssistantSource, AssistantStatus, Conversation } from "@/lib/assistant/types";

/**
 * STORE TRỢ LÝ AI phía trình duyệt — 1 bản dùng chung cho trang "Trợ lý AI" và mini-chat (nút nổi, P5).
 *
 * - Ngoài React (`useSyncExternalStore`): chuyển trang không làm mất luồng đang chảy (Next giữ trang cũ trong `<Activity>`);
 *   luồng khởi từ TRÌNH XỬ LÝ SỰ KIỆN (bấm Gửi), không bao giờ từ effect (bài học T8.02).
 * - GẮN `userId` (red team #2): đăng xuất / đăng nhập là `redirect` của Server Action = chuyển trang MỀM, module JS còn
 *   nguyên → nếu không gắn người, SV B dùng chung máy thấy hội thoại + điểm của SV A. `bind(userId)` do máy chủ render
 *   truyền xuống ở MỖI lần vào khu vực SV: khác người đang giữ ⇒ hủy luồng + xóa sạch. `reset()` gọi ngay trước đăng xuất.
 * - KHÔNG localStorage / sessionStorage (hợp đồng cookie Gđ 9 giữ nguyên 5 mục). Lịch sử ở máy chủ.
 */

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
  status: "streaming" | "done" | "error" | "stopped";
  cards?: AssistantCard[];
  sources?: AssistantSource[];
  grounded?: boolean;
  errorCode?: string;
  errorMessage?: string;
  retry?: boolean;
  rating?: AssistantRating;
  /** id tạm (chưa có id máy chủ) — chưa chấm 👍/👎 được */
  local?: boolean;
};

export type AssistantSnapshot = {
  userId: string | null;
  conversationId: string | null;
  title: string;
  messages: ChatMessage[];
  running: boolean;
  /** Câu cho vùng `role="status"` (đọc 1 lần mỗi pha + 1 lần khi xong) */
  announce: string;
  /** Dòng báo dưới ô nhập (đã che số, câu quá dài…) */
  notice: string | null;
  status: AssistantStatus | null;
};

type Deps = { fetch?: typeof fetch; endpoint?: string };

const EMPTY: Omit<AssistantSnapshot, "userId" | "status"> = {
  conversationId: null,
  title: "",
  messages: [],
  running: false,
  announce: "",
  notice: null,
};

let seq = 0;
const localId = () => `local-${++seq}`;

/** `crypto.randomUUID` chỉ có ở HTTPS / localhost — thử trên điện thoại qua `http://<IP LAN>` thì tự dựng UUID v4 (review). */
function uuid(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Bấm Dừng rồi hỏi ngay: máy chủ có thể chưa kịp nhả khóa (nền tảng báo ngắt kết nối trễ) → thử lại vài lần ngắn. */
const BUSY_RETRY = { windowMs: 15_000, waitMs: 1_500, max: 3 };

/** Câu ngắn cho trình đọc màn hình khi trả lời xong (câu dài → đọc tóm tắt, chi tiết đọc trong vùng tin). */
function doneAnnouncement(text: string): string {
  const plain = text.replace(/\*\*/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
  return plain.length > 600 ? "Trợ lý đã trả lời xong. Câu trả lời ở cuối danh sách tin." : `Trợ lý đã trả lời: ${plain}`;
}

export function createAssistantStore(deps: Deps = {}) {
  const doFetch = deps.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const endpoint = deps.endpoint ?? "/api/tro-ly";
  let state: AssistantSnapshot = { ...EMPTY, userId: null, status: null };
  let controller: AbortController | null = null;
  let lastStopAt = 0;
  const listeners = new Set<() => void>();

  const set = (patch: Partial<AssistantSnapshot>) => {
    state = { ...state, ...patch };
    for (const l of listeners) l();
  };
  const updateMessage = (id: string, patch: Partial<ChatMessage>) => {
    set({ messages: state.messages.map((m) => (m.id === id ? { ...m, ...patch } : m)) });
  };

  const abort = () => {
    controller?.abort();
    controller = null;
  };

  /** Câu trả lời đang chảy hết luồng (dừng / lỗi mạng) mà chưa có kết luận → giữ phần đã có. */
  const finishIfStreaming = (id: string, patch: Partial<ChatMessage>) => {
    const m = state.messages.find((x) => x.id === id);
    if (m && m.status === "streaming") updateMessage(id, patch);
  };

  async function send(raw: string): Promise<void> {
    const text = raw.trim();
    if (!text || state.running || !state.userId) return;
    if (text.length > MAX_QUESTION_CHARS) {
      set({ notice: `Câu hỏi tối đa 2.000 ký tự (đang có ${text.length.toLocaleString("vi-VN")}). Bạn rút gọn giúp mình nhé.` });
      return;
    }
    const owner = state.userId;
    const ctl = new AbortController();
    abort();
    controller = ctl;
    let answerId = localId();
    set({
      running: true,
      notice: null,
      announce: "",
      messages: [
        ...state.messages,
        { id: localId(), role: "user", text, status: "done", local: true },
        { id: answerId, role: "assistant", text: "", status: "streaming", local: true },
      ],
    });
    const stillMine = () => state.userId === owner && controller === ctl;
    try {
      let res: Response;
      for (let attempt = 0; ; attempt++) {
        res = await doFetch(endpoint, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ text, clientId: uuid(), ...(state.conversationId ? { conversationId: state.conversationId } : {}) }),
          signal: ctl.signal,
        });
        if (!stillMine()) return;
        const recentStop = Date.now() - lastStopAt < BUSY_RETRY.windowMs;
        if (res.status !== 409 || !recentStop || attempt >= BUSY_RETRY.max) break;
        const peek = (await res.clone().json().catch(() => null)) as { code?: string } | null;
        if (peek?.code !== "AI_BUSY") break;
        await new Promise((r) => setTimeout(r, BUSY_RETRY.waitMs));
        if (!stillMine() || ctl.signal.aborted) return;
      }
      const type = res.headers.get("content-type") ?? "";
      if (!res.ok || !type.includes("application/x-ndjson") || !res.body) {
        const body = (await res.json().catch(() => null)) as { code?: string; error?: string } | null;
        if (!stillMine()) return; // đổi người trong lúc đọc → không ghi lỗi của người cũ (review)
        const code = body?.code ?? "AI_ERROR";
        if (code === "AI_CONSENT_REQUIRED" && state.status) set({ status: { ...state.status, consent: { ...state.status.consent, granted: false } } });
        updateMessage(answerId, {
          status: "error",
          errorCode: code,
          errorMessage: body?.error ?? "Có lỗi khi gửi câu hỏi. Bạn thử lại nhé.",
          retry: res.status >= 500 && code !== "AI_DISABLED",
        });
        set({ announce: body?.error ?? "" });
        return;
      }
      let phaseSaid = "";
      for await (const ev of readNdjson(res.body)) {
        if (!stillMine()) return;
        switch (ev.t) {
          case "start":
            updateMessage(answerId, { id: ev.messageId, local: false });
            answerId = ev.messageId;
            set({
              conversationId: ev.conversationId,
              title: state.title || ev.title,
              notice: ev.masked ? "Đã che dãy số dài trước khi gửi." : state.notice,
            });
            break;
          case "status": {
            const label = ev.phase === "writing" ? WRITING_LABEL : (TOOL_PHASE_LABEL[ev.tool ?? ""] ?? "Đang tra dữ liệu…");
            if (label !== phaseSaid) {
              phaseSaid = label;
              set({ announce: label });
            }
            break;
          }
          case "delta": {
            const m = state.messages.find((x) => x.id === answerId);
            updateMessage(answerId, { text: (m?.text ?? "") + ev.text });
            break;
          }
          case "done":
            updateMessage(answerId, { text: ev.text, status: "done", cards: ev.cards, sources: ev.sources, grounded: ev.grounded });
            set({ announce: doneAnnouncement(ev.text) });
            break;
          case "error":
            updateMessage(answerId, { status: "error", errorCode: ev.code, errorMessage: ev.message, retry: ev.retry });
            set({ announce: ev.message });
            break;
        }
      }
    } catch {
      if (!stillMine()) return;
      if (ctl.signal.aborted) finishIfStreaming(answerId, { status: "stopped" });
      else {
        finishIfStreaming(answerId, {
          status: "error",
          errorCode: "BACKEND_UNAVAILABLE",
          errorMessage: "Không kết nối được máy chủ. Bạn thử lại nhé.",
          retry: true,
        });
      }
    } finally {
      if (stillMine()) {
        finishIfStreaming(answerId, { status: ctl.signal.aborted ? "stopped" : "error", retry: !ctl.signal.aborted });
        controller = null;
        set({ running: false });
      }
    }
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => state,
    /** Máy chủ render truyền `userId` xuống — người khác người đang giữ ⇒ hủy luồng + xóa sạch. */
    bind(userId: string) {
      if (state.userId === userId) return;
      abort();
      state = { ...EMPTY, userId, status: null };
      for (const l of listeners) l();
    },
    /** Gọi NGAY trước đăng xuất (menu người dùng). */
    reset() {
      abort();
      state = { ...EMPTY, userId: null, status: null };
      for (const l of listeners) l();
    },
    setStatus(status: AssistantStatus) {
      set({ status });
    },
    grantConsentLocally() {
      if (state.status) set({ status: { ...state.status, consent: { ...state.status.consent, granted: true, version: state.status.consent.current } } });
    },
    send,
    /** Dừng: hủy fetch (route handler → backend nhận ngắt kết nối → lưu "đã dừng" + nhả khóa). Giữ `controller` để
     *  lượt đang chạy nhận ra mình bị dừng (không phải bị thay người). */
    stop() {
      if (controller) lastStopAt = Date.now();
      controller?.abort();
    },
    async retry(messageId: string) {
      const idx = state.messages.findIndex((m) => m.id === messageId);
      const question = idx > 0 ? state.messages[idx - 1] : null;
      if (!question || question.role !== "user" || state.running) return;
      set({ messages: state.messages.filter((_, i) => i !== idx && i !== idx - 1) });
      await send(question.text);
    },
    /** Mở cuộc trò chuyện đã lưu (dữ liệu do máy chủ render). Đang chạy → không đổi (tránh cắt ngang luồng). */
    open(conversation: Conversation) {
      if (state.running || state.conversationId === conversation.id) return;
      set({
        conversationId: conversation.id,
        title: conversation.title,
        notice: null,
        announce: "",
        messages: conversation.messages.map((m) => ({
          id: m.id,
          role: m.role,
          text: m.text,
          status: m.role === "user" ? "done" : (m.status ?? "done"),
          cards: m.cards,
          sources: m.sources,
          grounded: m.grounded,
          errorCode: m.errorCode,
          errorMessage: m.errorCode ? "Câu trả lời bị gián đoạn." : undefined,
          rating: m.rating ?? null,
        })),
      });
    },
    startNew() {
      if (state.running) return;
      set({ conversationId: null, title: "", messages: [], notice: null, announce: "" });
    },
    /** Sau khi xóa cuộc đang mở (máy chủ đã xóa) → về trống. */
    forget(conversationId: string | "all") {
      if (state.running) return;
      if (conversationId === "all" || state.conversationId === conversationId) {
        set({ conversationId: null, title: "", messages: [], notice: null, announce: "" });
      }
    },
    setRating(messageId: string, rating: AssistantRating) {
      updateMessage(messageId, { rating });
    },
  };
}

export type AssistantStore = ReturnType<typeof createAssistantStore>;

/** Bản DÙNG CHUNG của trang + mini-chat. */
export const assistantStore = createAssistantStore();

const serverSnapshot: AssistantSnapshot = { ...EMPTY, userId: null, status: null };

export function useAssistant(): AssistantSnapshot {
  return useSyncExternalStore(assistantStore.subscribe, assistantStore.getSnapshot, () => serverSnapshot);
}
