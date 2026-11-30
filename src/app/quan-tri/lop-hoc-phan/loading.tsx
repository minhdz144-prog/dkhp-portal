import { Skeleton } from "@/components/ui/skeleton";

/** Skeleton đúng hình dạng trang danh sách (tiêu đề, ô tìm, bảng) — không dùng spinner. */
export default function Loading() {
  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6" aria-busy="true" aria-label="Đang tải danh sách lớp học phần">
      <div className="flex items-end justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-8 w-40" />
          <Skeleton className="h-4 w-80" />
        </div>
        <Skeleton className="h-10 w-36" />
      </div>
      <Skeleton className="h-10 w-full max-w-md" />
      <div className="space-y-2 rounded-2xl border bg-card p-4">
        {Array.from({ length: 8 }, (_, i) => (
          <Skeleton key={i} className="h-9 w-full" />
        ))}
      </div>
    </div>
  );
}
