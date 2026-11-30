"use client";

import { ThumbsDown, ThumbsUp } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { AssistantRating } from "@/lib/assistant/types";
import { rateAssistantMessageAction } from "@/server/actions/assistant";
import { assistantStore } from "./assistant-store";

const REASONS = [
  { value: "wrong_data", label: "Sai dữ liệu" },
  { value: "off_topic", label: "Không đúng câu hỏi" },
  { value: "unclear", label: "Khó hiểu" },
] as const;

/** 👍/👎 cho 1 câu trả lời — chỉ lưu trong tin (xóa hội thoại là xóa luôn). 👎 mở 3 lý do chọn sẵn (không ô chữ tự do). */
export function Rating({ messageId, rating }: { messageId: string; rating: AssistantRating | undefined }) {
  const [pending, startTransition] = useTransition();
  const [askReason, setAskReason] = useState(false);
  const value = rating?.value ?? 0;

  const save = (next: 1 | -1 | 0, reason: (typeof REASONS)[number]["value"] | null = null) =>
    startTransition(async () => {
      const prev = rating ?? null;
      const optimistic: AssistantRating = next === 0 ? null : { value: next, reason: next === -1 ? reason : null };
      assistantStore.setRating(messageId, optimistic);
      const res = await rateAssistantMessageAction({ messageId, value: next, reason });
      if (!res.ok) {
        assistantStore.setRating(messageId, prev);
        toast.error(res.error);
      }
    });

  return (
    <div className="flex flex-wrap items-center gap-1">
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Câu trả lời hữu ích"
        aria-pressed={value === 1}
        disabled={pending}
        className="size-11 sm:size-8"
        onClick={() => {
          setAskReason(false);
          save(value === 1 ? 0 : 1);
        }}
      >
        <ThumbsUp className={value === 1 ? "fill-current text-primary" : undefined} aria-hidden="true" />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Câu trả lời chưa tốt"
        aria-pressed={value === -1}
        disabled={pending}
        className="size-11 sm:size-8"
        onClick={() => {
          const next = value === -1 ? 0 : -1;
          setAskReason(next === -1);
          save(next);
        }}
      >
        <ThumbsDown className={value === -1 ? "fill-current text-destructive" : undefined} aria-hidden="true" />
      </Button>
      {askReason && value === -1 && (
        <div role="group" aria-label="Lý do chưa tốt" className="flex flex-wrap gap-1">
          {REASONS.map((r) => (
            <Button
              key={r.value}
              variant="outline"
              size="sm"
              className="max-sm:h-11"
              aria-pressed={rating?.reason === r.value}
              disabled={pending}
              onClick={() => save(-1, r.value)}
            >
              {r.label}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
