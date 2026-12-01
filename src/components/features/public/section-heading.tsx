import { cn } from "@/lib/utils";

/**
 * TIÊU ĐỀ KHỐI ở trang công khai (Gđ 16): `h2` (hoặc h3) + câu dẫn ngắn + 1 hành động bên phải (vd. "Xem thông báo").
 * Gom 1 kiểu để các khối có cùng thứ bậc chữ — góp ý GVHD 01/12 "rối": mỗi khối trước đây tự đặt cỡ chữ riêng.
 */
export function SectionHeading({
  id,
  title,
  description,
  action,
  as: H = "h2",
  className,
}: {
  id: string;
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  as?: "h2" | "h3";
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-end justify-between gap-x-6 gap-y-2", className)}>
      <div className="min-w-0 space-y-1">
        <H id={id} className="text-xl font-semibold tracking-tight sm:text-2xl">
          {title}
        </H>
        {description && <p className="max-w-2xl text-sm text-muted-foreground">{description}</p>}
      </div>
      {action}
    </div>
  );
}
