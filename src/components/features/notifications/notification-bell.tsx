"use client";

import { Bell, CheckCheck } from "lucide-react";
import Link from "next/link";
import { useTransition } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { formatDateTimeVN } from "@/lib/datetime";
import { cn } from "@/lib/utils";
import { markNotificationsReadAction } from "@/server/actions/notification";
import type { NotificationItem } from "@/server/services/notification.service";

/**
 * Chuông thông báo cá nhân ở thanh trên (T4.07). Dữ liệu lấy ở server (trong <Suspense> riêng của AppShell).
 * Bấm 1 thông báo → đánh dấu đã đọc + mở trang liên quan. Số chưa đọc đọc được bằng trình đọc màn hình qua aria-label.
 */
export function NotificationBell({ items, unread, allHref }: { items: NotificationItem[]; unread: number; allHref: string }) {
  const [pending, startTransition] = useTransition();
  const markRead = (ids: string[]) => startTransition(async () => void (await markNotificationsReadAction({ ids })));

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="relative flex size-9 items-center justify-center rounded-lg transition-colors hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-label={unread > 0 ? `Thông báo: ${unread} chưa đọc` : "Thông báo"}
      >
        <Bell className="size-5" aria-hidden="true" />
        {unread > 0 && (
          <span
            aria-hidden="true"
            className="absolute -top-0.5 -right-0.5 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground tabular-nums"
          >
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80 max-w-[calc(100vw-2rem)]">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="flex items-center justify-between px-2.5 py-2">
            <span className="text-sm font-semibold text-foreground">Thông báo</span>
            {unread > 0 && <span className="text-xs">{unread} chưa đọc</span>}
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        {items.length === 0 ? (
          <p className="px-2.5 py-6 text-center text-sm text-muted-foreground">Chưa có thông báo nào.</p>
        ) : (
          <DropdownMenuGroup>
            {items.map((n) => (
              <DropdownMenuItem
                key={n.id}
                className="flex h-auto items-start gap-2 px-2.5 py-2"
                render={n.href ? <Link href={n.href} /> : undefined}
                onClick={() => !n.read && markRead([n.id])}
              >
                <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.read ? "bg-transparent" : "bg-primary")} aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className={cn("block text-sm", !n.read && "font-semibold")}>
                    {n.title}
                    {!n.read && <span className="sr-only"> (chưa đọc)</span>}
                  </span>
                  {n.body && <span className="line-clamp-2 block text-xs text-muted-foreground">{n.body}</span>}
                  <span className="block text-[11px] text-muted-foreground tabular-nums">{formatDateTimeVN(new Date(n.createdAt))}</span>
                </span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
        )}
        <DropdownMenuSeparator />
        <div className="flex items-center justify-between gap-2 px-1 py-1">
          <DropdownMenuItem className="h-8 px-2 text-xs" disabled={pending || unread === 0} onClick={() => markRead([])}>
            <CheckCheck aria-hidden="true" />
            Đánh dấu đã đọc tất cả
          </DropdownMenuItem>
          <DropdownMenuItem className="h-8 px-2 text-xs font-medium text-primary" render={<Link href={allHref} />}>
            Xem tất cả
          </DropdownMenuItem>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
