"use client";

import Link from "next/link";
import { useMemo } from "react";
import { parseAnswer, type Inline } from "@/lib/assistant/parse-answer";

/**
 * Câu trả lời của Trợ lý → phần tử React. Đầu vào đã qua `parseAnswer` (lọc ở trình duyệt, kể cả lúc chữ đang chảy):
 * chỉ đoạn, danh sách, đậm, liên kết NỘI BỘ. TUYỆT ĐỐI không `dangerouslySetInnerHTML` — mọi chữ là text node.
 */
function InlineView({ item, onNavigate }: { item: Inline; onNavigate?: () => void }) {
  if (item.type === "strong") return <strong className="font-semibold">{item.text}</strong>;
  if (item.type === "link") {
    return (
      <Link href={item.href} onClick={onNavigate} className="font-medium text-primary underline underline-offset-2 hover:no-underline">
        {item.text}
      </Link>
    );
  }
  return <>{item.text}</>;
}

export function AnswerBlocks({ text, onNavigate }: { text: string; onNavigate?: () => void }) {
  const blocks = useMemo(() => parseAnswer(text), [text]);
  return (
    <div className="space-y-2 text-sm leading-relaxed" data-answer-text>
      {blocks.map((b, i) => {
        if (b.type === "p") {
          return (
            <p key={i} className="break-words">
              {b.inlines.map((x, j) => (
                <InlineView key={j} item={x} onNavigate={onNavigate} />
              ))}
            </p>
          );
        }
        const List = b.type === "ul" ? "ul" : "ol";
        return (
          <List key={i} className={b.type === "ul" ? "list-disc space-y-1 pl-5" : "list-decimal space-y-1 pl-5"}>
            {b.items.map((item, j) => (
              <li key={j} className="break-words">
                {item.map((x, k) => (
                  <InlineView key={k} item={x} onNavigate={onNavigate} />
                ))}
              </li>
            ))}
          </List>
        );
      })}
    </div>
  );
}
