"use client";

import { RotateCcw } from "lucide-react";
import { useId } from "react";
import { Button } from "@/components/ui/button";
import { TOOL_PHASE_LABEL, WRITING_LABEL } from "@/lib/assistant/suggestions";
import { cn } from "@/lib/utils";
import { AnswerBlocks } from "./answer-blocks";
import type { ChatMessage } from "./assistant-store";
import { DataCards } from "./data-cards";
import { Rating } from "./rating";

/**
 * 1 tin trong cuộc trò chuyện — `<article>` có tiêu đề ẩn ("Bạn hỏi" / "Trợ lý trả lời"). Tin đang chảy `aria-busy`;
 * vùng tin KHÔNG `aria-live` (trình đọc màn hình đọc qua vùng trạng thái riêng, không đọc từng mảnh chữ).
 */
export function MessageItem({
  message,
  onRetry,
  busy,
  onNavigate,
  phase,
}: {
  message: ChatMessage;
  onRetry: (id: string) => void;
  /** Luồng đang chạy (kể cả vài mili giây từ lúc nhận `error` tới lúc đóng): bấm "Thử lại" lúc này sẽ bị bỏ qua → khóa nút. */
  busy: boolean;
  onNavigate?: () => void;
  phase?: string;
}) {
  const headingId = useId();
  const mine = message.role === "user";
  return (
    <article aria-labelledby={headingId} aria-busy={message.status === "streaming" || undefined} className={cn("flex", mine && "justify-end")}>
      <h3 id={headingId} className="sr-only">
        {mine ? "Bạn hỏi" : "Trợ lý trả lời"}
      </h3>
      <div
        className={cn(
          "max-w-[92%] space-y-2 rounded-2xl px-3.5 py-2.5 sm:max-w-[85%]",
          mine ? "bg-primary text-primary-foreground" : "border bg-card",
        )}
        data-role={message.role}
        data-status={message.status}
      >
        {mine ? (
          <p className="text-sm break-words whitespace-pre-wrap">{message.text}</p>
        ) : (
          <>
            {message.text ? (
              <AnswerBlocks text={message.text} onNavigate={onNavigate} />
            ) : message.status === "streaming" ? (
              <p className="text-sm text-muted-foreground">{phase || WRITING_LABEL}</p>
            ) : null}
            {message.status === "stopped" && <p className="text-xs font-medium text-muted-foreground">Đã dừng</p>}
            {message.status === "error" && (
              <div className="flex flex-wrap items-center gap-2 rounded-lg bg-danger-subtle px-2.5 py-1.5 text-xs text-destructive">
                <span>{message.errorMessage ?? "Có lỗi khi trả lời."}</span>
                {message.retry && (
                  <Button variant="outline" size="sm" disabled={busy} onClick={() => onRetry(message.id)}>
                    <RotateCcw aria-hidden="true" />
                    Thử lại
                  </Button>
                )}
              </div>
            )}
            {message.status === "done" && (
              <>
                <DataCards cards={message.cards ?? []} sources={message.sources ?? []} grounded={message.grounded ?? true} onNavigate={onNavigate} />
                {!message.local && <Rating messageId={message.id} rating={message.rating} />}
              </>
            )}
          </>
        )}
      </div>
    </article>
  );
}

export function phaseLabel(announce: string): string | undefined {
  return Object.values(TOOL_PHASE_LABEL).includes(announce) || announce === WRITING_LABEL ? announce : undefined;
}
