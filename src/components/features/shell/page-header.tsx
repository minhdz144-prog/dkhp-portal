import { Construction, type LucideIcon } from "lucide-react";
import { EmptyState } from "@/components/features/common/empty-state";

/**
 * Tiêu đề trang khu vực (h1 + mô tả + nút hành động bên phải). v4 (Gđ 15): chip biểu tượng (cùng biểu tượng với mục menu,
 * `aria-hidden`) + tiêu đề đậm hơn. DOM `<header><…><h1>` giữ nguyên (E2E tìm theo vai trò heading level 1).
 * `icon` là component lucide → chỉ truyền từ Server Component (PageHeader không "use client").
 */
export function PageHeader({
  title,
  description,
  actions,
  icon: Icon,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  icon?: LucideIcon;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="flex min-w-0 items-start gap-3.5">
        {Icon && (
          <span
            aria-hidden="true"
            className="mt-0.5 grid size-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-primary-subtle to-surface text-primary shadow-xs ring-1 ring-border sm:size-12"
          >
            <Icon className="size-5 sm:size-6" strokeWidth={1.75} />
          </span>
        )}
        <div className="min-w-0 space-y-1">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
          {description && <p className="max-w-3xl text-sm text-muted-foreground">{description}</p>}
        </div>
      </div>
      {actions}
    </header>
  );
}

/** Trang khu vực chưa làm — vẫn đúng quy chuẩn trạng thái rỗng. Page gọi `requirePageUser` TRƯỚC khi render cái này. */
export function AreaPlaceholder({ title, description, when }: { title: string; description: string; when: string }) {
  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6">
      <PageHeader title={title} description={description} />
      <EmptyState icon={Construction} title="Chức năng đang được xây dựng" description={`Dự kiến hoàn thành: ${when}.`} />
    </div>
  );
}
