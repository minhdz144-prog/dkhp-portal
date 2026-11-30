"use client";

import { CircleAlert, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Trạng thái LỖI bắt buộc (docs/DESIGN.md mục 3): nói chuyện gì xảy ra + làm gì tiếp + "Thử lại".
 * Client Component vì có `onRetry`. Dùng trong `error.tsx` của mỗi route:
 *
 *   "use client";
 *   export default function Error({ retry }: { error: Error; retry: () => void }) {
 *     return <ErrorState onRetry={retry} />;
 *   }
 * (Next 16.4 dùng `retry` — KHÔNG phải `reset` như bản cũ)
 */
export function ErrorState({
  title = "Đã có lỗi xảy ra",
  description = "Hệ thống tạm thời không tải được dữ liệu. Vui lòng thử lại sau ít phút.",
  onRetry,
  className,
}: {
  title?: string;
  description?: string;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col items-center justify-center gap-3 rounded-2xl border border-destructive/30 bg-danger-subtle px-6 py-12 text-center",
        className,
      )}
    >
      {/* v4: biểu tượng trong vòng nhạt (trang trí) */}
      <span className="flex size-16 items-center justify-center rounded-full bg-surface text-destructive shadow-xs ring-8 ring-destructive/10">
        <CircleAlert className="size-8" strokeWidth={1.75} aria-hidden="true" />
      </span>
      <h3 className="text-base font-semibold">{title}</h3>
      <p className="max-w-sm text-sm text-muted-foreground">{description}</p>
      {onRetry && (
        <Button variant="outline" onClick={onRetry} className="mt-2">
          <RotateCcw aria-hidden="true" />
          Thử lại
        </Button>
      )}
    </div>
  );
}
