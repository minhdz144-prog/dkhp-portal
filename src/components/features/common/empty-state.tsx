import type { LucideIcon } from "lucide-react";
import { Inbox } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Trạng thái RỖNG bắt buộc (docs/DESIGN.md mục 3): giải thích + nút hành động.
 * Server Component (KHÔNG có "use client") → nhận được `icon` là component từ Server Component.
 * (Nếu đánh dấu "use client", truyền icon từ server sẽ lỗi: hàm không qua được ranh giới RSC.)
 */
export function EmptyState({
  icon: Icon = Inbox,
  title,
  description,
  action,
  className,
}: {
  icon?: LucideIcon;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed bg-card px-6 py-12 text-center",
        className,
      )}
    >
      {/* v4: biểu tượng trong vòng gradient nhạt (trang trí) */}
      <span className="flex size-16 items-center justify-center rounded-full bg-gradient-to-br from-primary-subtle to-surface text-primary shadow-xs ring-8 ring-primary-subtle/40">
        <Icon className="size-7" strokeWidth={1.75} aria-hidden="true" />
      </span>
      <h3 className="text-base font-semibold">{title}</h3>
      {description && <p className="max-w-sm text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
