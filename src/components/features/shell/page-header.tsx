import { Construction } from "lucide-react";
import { EmptyState } from "@/components/features/common/empty-state";

/** Tiêu đề trang khu vực (h1 + mô tả + nút hành động bên phải). v3: thứ bậc bằng cỡ/độ đậm, một họ sans. */
export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: React.ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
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
