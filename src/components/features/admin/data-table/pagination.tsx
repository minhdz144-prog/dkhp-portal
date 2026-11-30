import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/utils";

/**
 * Phân trang phía server bằng link (?page=n), giữ nguyên các tham số khác (q, bộ lọc…).
 * Server Component — không cần JS phía client.
 */
export function Pagination({
  page,
  pageCount,
  total,
  pageSize,
  params,
}: {
  page: number;
  pageCount: number;
  total: number;
  pageSize: number;
  /** tham số hiện tại cần giữ khi chuyển trang */
  params: Record<string, string>;
}) {
  const href = (p: number) => `?${new URLSearchParams({ ...params, page: String(p) })}`;
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  const linkClass = "inline-flex size-9 items-center justify-center rounded-lg border bg-card hover:bg-muted";
  const disabledClass = "pointer-events-none opacity-40";

  return (
    <nav aria-label="Phân trang" className="flex flex-wrap items-center justify-between gap-3 text-sm">
      <p className="text-muted-foreground tabular-nums">
        Hiển thị {from}–{to} / {total}
      </p>
      <div className="flex items-center gap-2">
        <Link
          href={href(page - 1)}
          aria-label="Trang trước"
          aria-disabled={page <= 1}
          tabIndex={page <= 1 ? -1 : undefined}
          className={cn(linkClass, page <= 1 && disabledClass)}
        >
          <ChevronLeft className="size-4" aria-hidden="true" />
        </Link>
        <span className="min-w-20 text-center tabular-nums" aria-current="page">
          Trang {page}/{pageCount}
        </span>
        <Link
          href={href(page + 1)}
          aria-label="Trang sau"
          aria-disabled={page >= pageCount}
          tabIndex={page >= pageCount ? -1 : undefined}
          className={cn(linkClass, page >= pageCount && disabledClass)}
        >
          <ChevronRight className="size-4" aria-hidden="true" />
        </Link>
      </div>
    </nav>
  );
}
