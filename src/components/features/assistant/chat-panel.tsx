"use client";

import { ArrowDown, Bot } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { MAX_QUESTION_CHARS, SUGGESTIONS } from "@/lib/assistant/suggestions";
import type { AssistantStatus, Conversation, ConversationSummary } from "@/lib/assistant/types";
import { cn } from "@/lib/utils";
import { assistantStore, useAssistant, type AssistantSnapshot } from "./assistant-store";
import { Composer } from "./composer";
import { ConsentGate } from "./consent-gate";
import { focusComposer } from "./focus";
import { HistorySheetButton, HistorySidebar, NewConversationButton } from "./history-list";
import { MessageItem, phaseLabel } from "./message-item";
import { StatusRegion } from "./status-region";

const BOTTOM_GAP = 80;

/**
 * Khung trò chuyện — DÙNG CHUNG cho trang `/sinh-vien/tro-ly` (`variant="page"`: có lịch sử) và mini-chat của nút nổi
 * (`variant="widget"`, P5: không lịch sử). Cả hai đọc CÙNG `assistantStore`.
 *
 * `userId` do MÁY CHỦ render truyền xuống → `bind(userId)`; trong lúc chưa bind (1 khung hình đầu) store còn giữ người
 * cũ → KHÔNG hiển thị gì của người cũ (red team #2).
 */
export function ChatPanel({
  variant,
  userId,
  status,
  conversations = [],
  initialConversation = null,
  prefill = "",
  onLater,
  onNavigate,
}: {
  variant: "page" | "widget";
  userId: string;
  status: AssistantStatus | null;
  conversations?: ConversationSummary[];
  initialConversation?: Conversation | null;
  prefill?: string;
  onLater?: () => void;
  onNavigate?: () => void;
}) {
  const router = useRouter();
  const raw = useAssistant();
  const mine = raw.userId === userId;
  const snap: AssistantSnapshot = mine
    ? raw
    : {
        ...raw,
        title: "",
        messages: [],
        conversationId: null,
        running: false,
        announce: "",
        notice: null,
        status: null,
      };
  const effectiveStatus = snap.status ?? status;

  // bind → trạng thái → mở cuộc đã lưu (?c=). KHÔNG bắt đầu luồng ở đây (luồng chỉ từ trình xử lý sự kiện).
  useLayoutEffect(() => {
    assistantStore.bind(userId);
    if (status) assistantStore.setStatus(status);
  }, [userId, status]);
  useEffect(() => {
    if (initialConversation) assistantStore.open(initialConversation);
  }, [initialConversation]);

  // Trả lời xong ở trang → làm mới danh sách lịch sử (máy chủ render)
  const wasRunning = useRef(false);
  useEffect(() => {
    if (variant === "page" && wasRunning.current && !snap.running && snap.conversationId)
      router.refresh();
    wasRunning.current = snap.running;
  }, [snap.running, snap.conversationId, variant, router]);

  // Tự cuộn khi đang ở gần đáy; ngược lại hiện "Xuống cuối"
  const scroller = useRef<HTMLDivElement>(null);
  const [atBottom, setAtBottom] = useState(true);
  const lastText = snap.messages.at(-1)?.text ?? "";
  useEffect(() => {
    const el = scroller.current;
    if (!el || !atBottom) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({ top: el.scrollHeight, behavior: reduce ? "auto" : "smooth" });
  }, [snap.messages.length, lastText, atBottom]);

  const send = (text: string) => {
    if (text.trim().length > MAX_QUESTION_CHARS) {
      void assistantStore.send(text); // đặt dòng báo "tối đa 2.000 ký tự", giữ nguyên chữ trong ô
      return false;
    }
    setAtBottom(true);
    void assistantStore.send(text);
    return true;
  };

  const later = onLater ?? (() => router.push("/sinh-vien"));
  const consented = effectiveStatus?.consent.granted ?? false;
  const enabled = effectiveStatus?.enabled ?? false;
  const phase = phaseLabel(snap.announce);

  const body = (
    <section
      aria-label="Trò chuyện với Trợ lý AI"
      className={cn(
        "flex min-w-0 flex-col gap-3",
        variant === "page" ? "rounded-2xl border bg-card p-3 sm:p-4" : "h-full",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="min-w-0 truncate text-sm font-semibold">
          {snap.title || "Cuộc trò chuyện mới"}
        </h2>
        <div className="flex items-center gap-2">
          {variant === "page" && <HistorySheetButton items={conversations} />}
          {variant === "page" && <NewConversationButton />}
          {variant === "widget" && (
            <Link
              href={
                snap.conversationId
                  ? `/sinh-vien/tro-ly?c=${snap.conversationId}`
                  : "/sinh-vien/tro-ly"
              }
              onClick={onNavigate}
              className="text-sm font-medium text-primary underline-offset-2 hover:underline"
            >
              Mở trang Trợ lý
            </Link>
          )}
        </div>
      </div>

      <div
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight <= BOTTOM_GAP);
        }}
        className={cn(
          "relative min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain pr-1",
          variant === "page" ? "h-[min(60dvh,40rem)] min-h-72" : "",
        )}
      >
        {snap.messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 py-6 text-center">
            <span className="flex size-12 items-center justify-center rounded-full bg-primary-subtle text-primary">
              <Bot className="size-6" aria-hidden="true" />
            </span>
            <p className="max-w-md text-sm text-muted-foreground">
              Hỏi về tín chỉ còn thiếu, lịch học, đợt đăng ký hay vì sao chưa đăng ký được một lớp.
              Trợ lý tra dữ liệu của chính bạn.
            </p>
            {consented && enabled && (
              <ul
                className="flex max-w-xl flex-wrap justify-center gap-2"
                aria-label="Câu hỏi gợi ý"
              >
                {SUGGESTIONS.map((s) => (
                  <li key={s}>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-auto min-h-11 whitespace-normal py-1.5 text-left sm:min-h-9"
                      disabled={snap.running}
                      onClick={() => {
                        send(s);
                        focusComposer();
                      }}
                    >
                      {s}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <ol className="space-y-3" aria-label="Tin trò chuyện">
            {snap.messages.map((m) => (
              <li key={m.id}>
                <MessageItem
                  message={m}
                  busy={snap.running}
                  onRetry={(id) => {
                    void assistantStore.retry(id);
                    focusComposer();
                  }}
                  onNavigate={onNavigate}
                  phase={m.status === "streaming" ? phase : undefined}
                />
              </li>
            ))}
          </ol>
        )}
      </div>
      {!atBottom && snap.messages.length > 0 && (
        <Button
          variant="outline"
          size="sm"
          className="self-center max-sm:h-11"
          onClick={() => setAtBottom(true)}
        >
          <ArrowDown aria-hidden="true" />
          Xuống cuối
        </Button>
      )}

      <StatusRegion text={snap.announce} />

      {!effectiveStatus ? (
        <p role="alert" className="rounded-lg bg-danger-subtle px-3 py-2 text-sm text-destructive">
          Không tải được Trợ lý AI. Bạn thử tải lại trang nhé.
        </p>
      ) : !enabled ? (
        <p className="rounded-lg bg-surface-muted px-3 py-2 text-sm text-muted-foreground">
          Trợ lý AI đang tạm ngưng. Bạn vẫn xem được mọi thông tin ở các trang của mục Sinh viên.
        </p>
      ) : !consented ? (
        <ConsentGate
          version={effectiveStatus.consent.current}
          onLater={later}
          compact={variant === "widget"}
        />
      ) : (
        <>
          <Composer
            running={snap.running}
            notice={snap.notice}
            initialValue={prefill}
            onSend={send}
            onStop={() => assistantStore.stop()}
            autoFocus={variant === "widget"}
          />
          <p className="text-xs text-muted-foreground">
            Câu trả lời do AI tạo (Google Gemini), có thể sai — đối chiếu thẻ dữ liệu. Đã dùng{" "}
            {effectiveStatus.quota.usedToday}/{effectiveStatus.quota.perDay} lượt hỏi hôm nay.
          </p>
        </>
      )}
    </section>
  );

  if (variant === "widget") return body;
  return (
    <div className="grid gap-6 lg:grid-cols-[15rem_minmax(0,1fr)]">
      <HistorySidebar items={conversations} />
      {body}
    </div>
  );
}
