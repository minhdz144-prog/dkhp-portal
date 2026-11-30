import { Search, SearchX } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/features/common/empty-state";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { NEWS_CATEGORIES } from "@/lib/news-categories";
import { cn } from "@/lib/utils";
import { listNews } from "@/server/services/public.service";
import { NewsRow } from "./news-story";

/**
 * Danh sách thông báo kiểu báo (Design v2, T5.02): thanh chuyên mục bằng CHỮ (gạch chân mục đang xem),
 * tìm theo tiêu đề (form GET), các tin là hàng có kẻ. Không cần JS.
 */
export async function NewsList({ category, q, page }: { category: string | null; q: string; page: number }) {
  const data = await listNews({ category, q, page });
  const base = category ? `/thong-bao/${category}` : "/thong-bao";
  const href = (p: number) => `${base}?${new URLSearchParams({ ...(q ? { q } : {}), ...(p > 1 ? { page: String(p) } : {}) })}`;

  return (
    <div className="space-y-6">
      <nav aria-label="Chuyên mục thông báo" className="-mx-4 overflow-x-auto border-b px-4 sm:mx-0 sm:px-0">
        <ul className="flex w-max gap-6">
          {[{ slug: null, name: "Tất cả" }, ...NEWS_CATEGORIES].map((c) => {
            const active = c.slug === category;
            return (
              <li key={c.slug ?? "all"}>
                <Link
                  href={c.slug ? `/thong-bao/${c.slug}` : "/thong-bao"}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "-mb-px inline-flex h-11 items-center border-b-2 text-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    active ? "border-coral text-foreground" : "border-transparent text-muted-foreground hover:border-border hover:text-foreground",
                  )}
                >
                  {c.name}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <form method="get" action={base} role="search" className="flex max-w-md gap-2">
        <label htmlFor="news-q" className="sr-only">
          Tìm thông báo
        </label>
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input id="news-q" name="q" type="search" defaultValue={q} placeholder="Tìm theo tiêu đề…" className="pl-9" />
        </div>
        <Button type="submit" variant="secondary">
          Tìm
        </Button>
      </form>

      {data.total === 0 ? (
        <EmptyState
          icon={SearchX}
          title={q ? `Không có thông báo nào khớp “${q}”` : "Chuyên mục chưa có thông báo"}
          description="Thử từ khóa khác hoặc xem chuyên mục khác."
          action={q ? <Button variant="outline" render={<Link href={base} />}>Xóa tìm kiếm</Button> : undefined}
        />
      ) : (
        <>
          <p className="text-sm text-muted-foreground tabular-nums">{data.total} thông báo</p>
          <ul className="divide-y border-t-2 border-foreground">
            {data.items.map((item) => (
              <li key={item.slug}>
                <NewsRow n={item} />
              </li>
            ))}
          </ul>
          {data.pageCount > 1 && (
            <nav aria-label="Phân trang" className="flex items-center justify-center gap-2">
              <Button variant="outline" disabled={data.page <= 1} render={data.page > 1 ? <Link href={href(data.page - 1)} /> : undefined}>
                Trang trước
              </Button>
              <span className="text-sm tabular-nums">
                Trang {data.page}/{data.pageCount}
              </span>
              <Button variant="outline" disabled={data.page >= data.pageCount} render={data.page < data.pageCount ? <Link href={href(data.page + 1)} /> : undefined}>
                Trang sau
              </Button>
            </nav>
          )}
        </>
      )}
    </div>
  );
}

export function NewsListSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Đang tải thông báo">
      <Skeleton className="h-11 w-full max-w-2xl" />
      <Skeleton className="h-10 w-full max-w-md" />
      <div className="space-y-4">
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className="h-28" />
        ))}
      </div>
    </div>
  );
}
