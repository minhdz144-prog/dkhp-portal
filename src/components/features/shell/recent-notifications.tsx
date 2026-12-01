import { ArrowRight, Bell } from "lucide-react";
import Link from "next/link";
import { bentoCell } from "@/components/features/shell/area-overview";
import { formatDateVN } from "@/lib/datetime";
import { cn } from "@/lib/utils";
import type { NotificationItem } from "@/server/services/notification.service";

/**
 * THẺ "THÔNG BÁO MỚI" ở Tổng quan SV (Gđ 16 — A3): thay thẻ "Học phí" (trùng ô số liệu "Học phí" của dải chào). 3 thông báo
 * cá nhân mới nhất (đăng ký, đôn chỗ, điểm, học phí…) — thông tin chưa có ở đâu khác trên Tổng quan (chuông ở thanh trên
 * chỉ hiện số). Dữ liệu là API đọc SẴN CÓ (`listMyNotifications`, lọc theo phiên) — backend không đổi.
 */
export function RecentNotifications({ data }: { data: { items: NotificationItem[]; unread: number } | null }) {
  const items = data?.items.slice(0, 3) ?? [];
  return (
    <section aria-labelledby="thong-bao-moi" className={cn(bentoCell, "flex flex-col gap-3")}>
      <div className="flex items-center justify-between gap-2">
        <h2 id="thong-bao-moi" className="text-base font-semibold">
          Thông báo mới
          {data && data.unread > 0 && <span className="ml-2 text-sm font-normal text-muted-foreground tabular-nums">({data.unread} chưa đọc)</span>}
        </h2>
        <span className="grid size-9 place-items-center rounded-xl bg-primary-subtle text-primary" aria-hidden="true">
          <Bell className="size-5" strokeWidth={1.75} />
        </span>
      </div>
      {data === null ? (
        <p className="text-sm text-muted-foreground">Chưa tải được thông báo — mở trang Thông báo để xem.</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-muted-foreground">Chưa có thông báo nào. Khi bạn đăng ký học phần hoặc có điểm mới, thông báo sẽ hiện ở đây.</p>
      ) : (
        <ul className="divide-y">
          {items.map((n) => (
            <li key={n.id} className="flex gap-2 py-2 first:pt-0">
              <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.read ? "bg-border" : "bg-coral")} aria-hidden="true" />
              <span className="min-w-0 text-sm">
                {n.href ? (
                  <Link href={n.href} className={cn("line-clamp-2 underline-offset-4 hover:underline", !n.read && "font-medium")}>
                    {n.title}
                    {!n.read && <span className="sr-only"> (chưa đọc)</span>}
                  </Link>
                ) : (
                  <span className={cn("line-clamp-2", !n.read && "font-medium")}>
                    {n.title}
                    {!n.read && <span className="sr-only"> (chưa đọc)</span>}
                  </span>
                )}
                <time dateTime={n.createdAt} className="block text-xs text-muted-foreground tabular-nums">
                  {formatDateVN(new Date(n.createdAt))}
                </time>
              </span>
            </li>
          ))}
        </ul>
      )}
      <Link
        href="/sinh-vien/thong-bao-ca-nhan"
        className="mt-auto inline-flex items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline"
      >
        Xem tất cả thông báo <ArrowRight className="size-4" aria-hidden="true" />
      </Link>
    </section>
  );
}
