import { ChevronDown } from "lucide-react";
import { GUIDE_FAQ } from "@/lib/guide/faq";

/**
 * Câu hỏi thường gặp (T8.02) — `<details>/<summary>` gốc của HTML: không JS vẫn mở/đóng được, bàn phím + trình đọc
 * màn hình hiểu sẵn. Nội dung ở `src/lib/guide/faq.ts` (vitest quét chữ cấm, RT12).
 */
export function GuideFaq() {
  return (
    <div className="divide-y rounded-2xl border bg-surface">
      {GUIDE_FAQ.map((f) => (
        <details key={f.id} id={`hoi-${f.id}`} className="group px-4 sm:px-5">
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 rounded-sm py-3 font-medium focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none [&::-webkit-details-marker]:hidden">
            {f.q}
            <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
          </summary>
          <div className="space-y-2 pb-4 text-sm text-muted-foreground">
            {f.a.map((p) => (
              <p key={p}>{p}</p>
            ))}
          </div>
        </details>
      ))}
    </div>
  );
}
