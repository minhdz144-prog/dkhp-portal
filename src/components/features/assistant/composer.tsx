"use client";

import { SendHorizontal, Square } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { COUNTER_FROM, MAX_QUESTION_CHARS } from "@/lib/assistant/suggestions";
import { cn } from "@/lib/utils";

/**
 * Ô nhập câu hỏi (textarea tự viết — repo không có `ui/textarea`, kiểu theo `ui/input.tsx`).
 * - Enter gửi, Shift+Enter xuống dòng. BỎ QUA Enter khi đang gõ bộ gõ tiếng Việt (`isComposing` / keyCode 229 — Enter để
 *   chốt chữ đang gõ, không phải để gửi). Màn hình chạm (`pointer: coarse`): Enter = xuống dòng, gửi bằng nút.
 * - Đang trả lời: nút Gửi → Dừng ở CÙNG chỗ; Esc cũng dừng; focus ở lại ô nhập.
 * - Đếm ký tự từ 1.800 (`aria-describedby`), chặn ở 2.000.
 */
export function Composer({
  running,
  disabled,
  notice,
  initialValue = "",
  onSend,
  onStop,
  autoFocus,
}: {
  running: boolean;
  disabled?: boolean;
  notice: string | null;
  initialValue?: string;
  onSend: (text: string) => boolean;
  onStop: () => void;
  autoFocus?: boolean;
}) {
  const [value, setValue] = useState(initialValue);
  const ref = useRef<HTMLTextAreaElement>(null);
  const counterId = useId();
  const noticeId = useId();
  const length = value.length;
  const tooLong = length > MAX_QUESTION_CHARS;

  useEffect(() => {
    if (autoFocus) ref.current?.focus();
  }, [autoFocus]);

  // Tự giãn chiều cao theo nội dung (tối đa ~6 dòng)
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [value]);

  const submit = () => {
    if (running || disabled || !value.trim()) return;
    if (onSend(value)) setValue("");
    ref.current?.focus();
  };

  return (
    <form
      className="space-y-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="flex items-end gap-2">
        <label className="sr-only" htmlFor={`${counterId}-input`}>
          Câu hỏi cho Trợ lý AI
        </label>
        <textarea
          id={`${counterId}-input`}
          data-assistant-input
          ref={ref}
          rows={1}
          value={value}
          disabled={disabled}
          placeholder="Hỏi về tín chỉ, lịch học, điều kiện đăng ký…"
          aria-describedby={[length >= COUNTER_FROM ? counterId : "", notice ? noticeId : ""].filter(Boolean).join(" ") || undefined}
          aria-invalid={tooLong || undefined}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && running) {
              e.preventDefault();
              onStop();
              return;
            }
            if (e.key !== "Enter" || e.shiftKey) return;
            if (e.nativeEvent.isComposing || e.keyCode === 229) return; // bộ gõ tiếng Việt đang chốt chữ
            if (window.matchMedia?.("(pointer: coarse)").matches) return; // điện thoại: Enter = xuống dòng
            e.preventDefault();
            submit();
          }}
          className={cn(
            "max-h-40 min-h-11 w-full min-w-0 resize-none rounded-lg border border-input bg-card px-3 py-2.5 text-base transition-colors outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive md:text-sm dark:bg-input/30",
          )}
        />
        {running ? (
          <Button
            type="button"
            variant="outline"
            size="lg"
            className="h-11 shrink-0"
            onClick={() => {
              onStop();
              ref.current?.focus(); // nút Dừng biến mất ngay → focus về ô nhập, hỏi tiếp được liền
            }}
          >
            <Square aria-hidden="true" />
            Dừng
          </Button>
        ) : (
          <Button type="submit" size="lg" className="h-11 shrink-0" disabled={disabled || !value.trim()}>
            <SendHorizontal aria-hidden="true" />
            Gửi
          </Button>
        )}
      </div>
      <div className="flex flex-wrap justify-between gap-x-3 text-xs text-muted-foreground">
        <span id={noticeId} className={cn(!notice && "sr-only")}>
          {notice}
        </span>
        {length >= COUNTER_FROM && (
          <span id={counterId} className={cn("tabular-nums", tooLong && "font-medium text-destructive")}>
            {length.toLocaleString("vi-VN")}/{MAX_QUESTION_CHARS.toLocaleString("vi-VN")} ký tự
          </span>
        )}
      </div>
    </form>
  );
}
