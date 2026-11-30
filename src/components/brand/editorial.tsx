import { cn } from "@/lib/utils";
import { TodayLine } from "./today-line";

/**
 * Thành phần đầu trang dùng chung. Tên giữ từ v2 "Báo + tuyến" (T5.01) để không phải sửa nơi gọi;
 * ruột đổi theo v3 "App hiện đại" (T7.01): một họ sans, thứ bậc bằng cỡ/độ đậm, không kẻ đôi.
 */

/** Nhãn nhỏ phía trên tiêu đề/khối ("Lộ trình của bạn", "Đào tạo"). v3: chữ thường, màu chữ phụ. */
export function Kicker({ children, className, as: Tag = "p" }: { children: React.ReactNode; className?: string; as?: "p" | "span" | "h2" | "h3" }) {
  return <Tag className={cn("font-sans text-xs font-medium text-muted-foreground", className)}>{children}</Tag>;
}

/**
 * Đầu trang: dòng nhỏ (tên ấn phẩm · ngày hôm nay) → tiêu đề → mô tả.
 * Ngày tính ở trình duyệt (`TodayLine`) vì trang công khai được cache ở server.
 */
export function Masthead({
  title,
  edition,
  lead,
  className,
  headingLevel = 1,
}: {
  title: React.ReactNode;
  /** dòng nhỏ phía trên, ví dụ "Cổng đào tạo · Trường ĐH Nguyễn Tất Thành" */
  edition: string;
  lead?: React.ReactNode;
  className?: string;
  headingLevel?: 1 | 2;
}) {
  const H = headingLevel === 1 ? "h1" : "h2";
  return (
    <header className={cn("space-y-2", className)}>
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-muted-foreground">
        <span>{edition}</span>
        <TodayLine className="tabular-nums before:mr-2 before:content-['·'] empty:hidden" />
      </p>
      <H className="text-2xl font-semibold tracking-tight text-balance sm:text-3xl">{title}</H>
      {lead && <p className="max-w-2xl text-sm text-muted-foreground sm:text-base">{lead}</p>}
    </header>
  );
}
