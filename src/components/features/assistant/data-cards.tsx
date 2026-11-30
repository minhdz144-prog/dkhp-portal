"use client";

import { CircleCheck, CircleAlert, Database, FileText, TriangleAlert } from "lucide-react";
import Link from "next/link";
import type { AssistantCard, AssistantSource } from "@/lib/assistant/types";

/**
 * "Dữ liệu đã dùng" + "Nguồn" — dựng ở MÁY CHỦ từ kết quả công cụ (không phải chữ của model) → SV tự đối chiếu ở trang
 * gốc. Thẻ LUẬT của `explain_registration` hiện đúng mã + câu của bộ luật đăng ký.
 */
export function DataCards({
  cards,
  sources,
  grounded,
  onNavigate,
}: {
  cards: AssistantCard[];
  sources: AssistantSource[];
  grounded: boolean;
  onNavigate?: () => void;
}) {
  if (cards.length === 0 && sources.length === 0) {
    return <p className="text-xs text-muted-foreground">Câu trả lời này không dựa trên dữ liệu của bạn.</p>;
  }
  return (
    <div className="space-y-2">
      {!grounded && (
        <p className="flex items-start gap-1.5 rounded-lg bg-warning-subtle px-2.5 py-1.5 text-xs text-foreground">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden="true" />
          Có mã lớp/học phần chưa đối chiếu được với dữ liệu — xem thẻ dữ liệu bên dưới.
        </p>
      )}
      {cards.length > 0 && (
        <div>
          <p className="mb-1 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <Database className="size-3.5" aria-hidden="true" />
            Dữ liệu đã dùng
          </p>
          <ul className="space-y-1.5">
            {cards.map((c, i) => (
              <li key={`${c.tool}-${i}`} className="rounded-lg border bg-surface px-3 py-2 text-xs">
                <Link href={c.href} onClick={onNavigate} className="font-medium text-primary underline-offset-2 hover:underline">
                  {c.title}
                </Link>
                {c.rule ? (
                  <ul className="mt-1 space-y-1">
                    {c.rule.ok ? (
                      <li className="flex items-start gap-1.5">
                        <CircleCheck className="mt-0.5 size-3.5 shrink-0 text-success" aria-hidden="true" />
                        Đủ điều kiện đăng ký lớp {c.rule.classCode}.
                      </li>
                    ) : (
                      c.rule.violations.map((v) => (
                        <li key={v.code} className="flex items-start gap-1.5">
                          <CircleAlert className="mt-0.5 size-3.5 shrink-0 text-destructive" aria-hidden="true" />
                          <span>
                            <span className="font-mono text-[0.7rem] text-muted-foreground">{v.code}</span> {v.message}
                          </span>
                        </li>
                      ))
                    )}
                  </ul>
                ) : (
                  <span className="text-muted-foreground"> · {c.summary}</span>
                )}
                <span className="block text-[0.7rem] text-muted-foreground">Lấy lúc {c.at}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {sources.length > 0 && (
        <div>
          <p className="mb-1 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <FileText className="size-3.5" aria-hidden="true" />
            Nguồn
          </p>
          <ul className="space-y-1 text-xs">
            {sources.map((s) => (
              <li key={s.href}>
                <Link href={s.href} onClick={onNavigate} className="text-primary underline-offset-2 hover:underline">
                  {s.title}
                </Link>{" "}
                <span className="text-muted-foreground">· {s.date}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
