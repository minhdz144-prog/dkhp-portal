import { Bell, BellOff } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/features/common/empty-state";
import { PageHeader } from "@/components/features/shell/page-header";
import type { CurrentUser } from "@/lib/auth-guard";
import { formatDateTimeVN } from "@/lib/datetime";
import { cn } from "@/lib/utils";
import { listMyNotifications } from "@/server/services/notification.service";
import { MarkAllReadButton } from "./mark-all-read-button";

/** Nội dung trang "Thông báo của tôi" (dùng chung SV/GV). Page gọi requirePageUser trước rồi truyền user vào. */
export async function NotificationPage({ user }: { user: CurrentUser }) {
  const { items, unread } = await listMyNotifications(user, 100);
  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 p-4 sm:p-6">
      <PageHeader icon={Bell}
        title="Thông báo của tôi"
        description="Thông báo cá nhân về đăng ký học phần, điểm và tài khoản. Tự xóa sau 90 ngày."
        actions={<MarkAllReadButton disabled={unread === 0} />}
      />
      {items.length === 0 ? (
        <EmptyState icon={BellOff} title="Chưa có thông báo nào" description="Khi bạn đăng ký học phần hoặc có điểm mới, thông báo sẽ hiện ở đây." />
      ) : (
        <ul className="divide-y rounded-2xl border bg-surface">
          {items.map((n) => {
            const content = (
              <>
                <span className={cn("mt-1.5 size-2.5 shrink-0 rounded-full", n.read ? "bg-border" : "bg-primary")} aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className={cn("block text-sm", !n.read && "font-semibold")}>
                    {n.title}
                    {!n.read && <span className="sr-only"> (chưa đọc)</span>}
                  </span>
                  {n.body && <span className="block text-sm text-muted-foreground">{n.body}</span>}
                </span>
                <time dateTime={n.createdAt} className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {formatDateTimeVN(new Date(n.createdAt))}
                </time>
              </>
            );
            return (
              <li key={n.id}>
                {n.href ? (
                  <Link href={n.href} className="flex items-start gap-3 px-4 py-3 transition-colors hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    {content}
                  </Link>
                ) : (
                  <div className="flex items-start gap-3 px-4 py-3">{content}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
