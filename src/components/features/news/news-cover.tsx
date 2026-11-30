import { formatDateVN } from "@/lib/datetime";
import { categoryLine, extractDocNumber } from "@/lib/news-cover";
import { newsCategoryName } from "@/lib/news-categories";
import { cn } from "@/lib/utils";

const TEXT = { 1: "text-line-1", 2: "text-line-2", 3: "text-line-3", 4: "text-line-4" } as const;
const BG = { 1: "bg-line-1", 2: "bg-line-2", 3: "bg-line-3", 4: "bg-line-4" } as const;

/**
 * Ảnh bìa CHỮ cho tin không có ảnh (Design v2, T5.01) — thay icon "ảnh vỡ".
 * Nội dung lấy từ chính tin: số hiệu văn bản (nếu có) hoặc ngày đăng, màu theo chuyên mục.
 * Trang trí thuần → aria-hidden (tiêu đề tin đã có ở thẻ chứa).
 */
export function NewsCover({
  category,
  publishedAt,
  text,
  className,
  size = "md",
}: {
  category: string;
  publishedAt: string;
  /** đoạn văn để tìm số hiệu ("…thông báo số 357/TB-NTT…") */
  text?: string | null;
  className?: string;
  /** lg: bìa của tin đầu trang (khối lớn → chữ lớn, không để trống) */
  size?: "md" | "lg";
}) {
  const lg = size === "lg";
  const line = categoryLine(category);
  const doc = extractDocNumber(text);
  const [d, m, y] = formatDateVN(new Date(publishedAt)).split("/");
  return (
    <div aria-hidden="true" className={cn("relative flex h-full flex-col justify-between overflow-hidden bg-surface-muted", lg ? "p-6 sm:p-10" : "p-4", className)}>
      <span className={cn("absolute inset-x-0 top-0 h-1.5", BG[line])} />
      <span className={cn("pt-1 font-semibold tracking-[0.16em] text-muted-foreground uppercase", lg ? "text-xs" : "text-[10px]")}>{newsCategoryName(category)}</span>
      {doc ? (
        <span className="leading-none">
          <span className={cn("block text-muted-foreground italic", lg ? "text-lg" : "text-xs")}>Văn bản số</span>
          {/* Số hiệu không bao giờ xuống dòng giữa chừng ("357/TB-" / "NTT"); số hiệu dài thì chữ nhỏ hơn */}
          <span className={cn("block font-semibold tracking-tight whitespace-nowrap tabular-nums", lg ? "text-5xl sm:text-7xl" : doc.length > 10 ? "text-lg" : "text-2xl", TEXT[line])}>{doc}</span>
        </span>
      ) : (
        <span className={cn("leading-none font-semibold tabular-nums", lg ? "text-8xl" : "text-5xl", TEXT[line])}>
          {d}
          <span className="text-muted-foreground">/{m}</span>
        </span>
      )}
      <span className="flex items-center gap-2 text-[10px] text-muted-foreground tabular-nums">
        <span className="h-px flex-1 bg-rule" />
        {y}
      </span>
    </div>
  );
}
