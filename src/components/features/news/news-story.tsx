import Image from "next/image";
import Link from "next/link";
import { Kicker } from "@/components/brand/editorial";
import { formatDateVN } from "@/lib/datetime";
import { newsCategoryName } from "@/lib/news-categories";
import { cn } from "@/lib/utils";
import type { NewsListItem } from "@/server/services/public.service";
import { NewBadge } from "./new-badge";
import { categoryLine } from "@/lib/news-cover";
import { newsCategoryImage } from "@/lib/public-images";

/**
 * Tin theo dàn trang báo (Design v2, T5.02) — thay "thẻ tin" v1.
 * Cả khối bấm được nhờ liên kết phủ (after:inset-0) nhưng chỉ tiêu đề là liên kết → trình đọc màn hình đọc gọn.
 */

const href = (n: NewsListItem) => `/thong-bao/bai/${n.slug}`;

/** Nhãn nguồn "[NTTU]"… — ẩn "[THÔNG BÁO]" vì gần như tin nào cũng có (lặp lại thành nhiễu, không mang thông tin). */
function Tag({ tag }: { tag: string | null }) {
  return tag && tag.trim().toUpperCase() !== "THÔNG BÁO" ? <span className="mr-1.5 font-sans text-[0.7em] font-bold tracking-wide text-coral-text uppercase">[{tag}]</span> : null;
}

function Dateline({ n, className }: { n: NewsListItem; className?: string }) {
  return (
    <p className={cn("flex flex-wrap items-center gap-2 text-xs text-muted-foreground", className)}>
      <time dateTime={n.publishedAt} className="tabular-nums">
        {formatDateVN(new Date(n.publishedAt))}
      </time>
      <NewBadge publishedAt={n.publishedAt} />
    </p>
  );
}

const DOT = { 1: "bg-line-1", 2: "bg-line-2", 3: "bg-line-3", 4: "bg-line-4" } as const;

/** Nhãn chuyên mục có chấm màu tuyến (cùng màu với chuyên mục ở trang Thông báo). */
export function CategoryLabel({ slug, className }: { slug: string; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground", className)}>
      <span className={cn("size-2 shrink-0 rounded-full", DOT[categoryLine(slug)])} aria-hidden="true" />
      {newsCategoryName(slug)}
    </span>
  );
}

/** Ô ngày lớn "04 / th11 · 2026" — mốc thời gian là thông tin chính của 1 thông báo. */
export function DateBox({ iso, withYear = false, className }: { iso: string; withYear?: boolean; className?: string }) {
  const [d, m, y] = formatDateVN(new Date(iso)).split("/");
  return (
    <time
      dateTime={iso}
      className={cn("flex w-14 shrink-0 flex-col items-center rounded-xl border bg-surface-muted py-1.5 leading-none tabular-nums", className)}
    >
      <span className="text-xl font-semibold text-foreground">{d}</span>
      <span className="mt-1 text-[11px] text-muted-foreground">th{m}</span>
      {withYear && <span className="mt-0.5 text-[11px] text-muted-foreground">{y}</span>}
    </time>
  );
}

/**
 * Tin nổi bật (Gđ 16, T16.02): ẢNH CHUYÊN MỤC lớn 16:9 ở trên (ảnh trường — `NEWS_CATEGORY_IMAGE`; ảnh scan/QR của PĐT
 * chỉ hiện trong bài), nhãn chuyên mục + tiêu đề + sapo + ngày ở dưới. (v3 T7.05: thẻ ngang, ảnh scan hoặc bìa chữ.)
 * Ảnh trang trí → `alt=""`; nằm dưới mép gấp → lazy.
 */
export function LeadStory({ n, headingLevel = 2 }: { n: NewsListItem; headingLevel?: 2 | 3 }) {
  const H = headingLevel === 2 ? "h2" : "h3";
  const img = newsCategoryImage(n.category);
  return (
    <article className="group relative flex h-full flex-col overflow-hidden rounded-2xl border bg-surface shadow-xs transition-shadow hover:shadow-md">
      <div className="relative aspect-[16/9] overflow-hidden bg-surface-muted">
        <Image
          src={img.file}
          alt=""
          fill
          sizes="(min-width: 1024px) 44rem, 100vw"
          className="object-cover transition-transform duration-500 group-hover:scale-[1.02] motion-reduce:transition-none"
          style={{ objectPosition: img.position }}
        />
      </div>
      <div className="flex flex-1 flex-col gap-2 p-5 sm:p-6">
        <CategoryLabel slug={n.category} />
        <H className="text-xl leading-snug font-semibold text-balance sm:text-2xl">
          <Link href={href(n)} className="after:absolute after:inset-0 group-hover:underline focus-visible:outline-none group-focus-within:underline">
            <Tag tag={n.tag} />
            {n.title}
          </Link>
        </H>
        {n.excerpt && <p className="line-clamp-2 max-w-prose text-sm text-muted-foreground">{n.excerpt}</p>}
        <Dateline n={n} className="mt-auto pt-1" />
      </div>
    </article>
  );
}

/** Tiêu đề tin (cột phụ / theo chuyên mục): nhãn + tiêu đề serif + ngày, không ảnh. */
export function StoryHeadline({
  n,
  showKicker = true,
  size = "md",
  as: H = "h3",
}: {
  n: NewsListItem;
  showKicker?: boolean;
  size?: "sm" | "md";
  as?: "h3" | "h4";
}) {
  return (
    <article className="group relative space-y-1.5">
      {showKicker && <Kicker className="text-[10px]">{newsCategoryName(n.category)}</Kicker>}
      <H className={cn("leading-snug font-semibold", size === "md" ? "text-lg" : "text-base")}>
        <Link href={href(n)} className="after:absolute after:inset-0 group-hover:underline focus-visible:outline-none group-focus-within:underline">
          <Tag tag={n.tag} />
          {n.title}
        </Link>
      </H>
      <Dateline n={n} />
    </article>
  );
}

/** Tin vắn (Gđ 16): ô ngày lớn bên trái, tiêu đề + nhãn chuyên mục chấm màu bên phải, kẻ giữa các dòng. */
export function BriefList({ items, className }: { items: NewsListItem[]; className?: string }) {
  return (
    <ol className={cn("divide-y", className)}>
      {items.map((n) => (
        <li key={n.slug} className="group relative flex gap-4 py-3.5 first:pt-0 last:pb-0">
          <DateBox iso={n.publishedAt} />
          <div className="min-w-0 space-y-1">
            <Link
              href={href(n)}
              className="line-clamp-3 text-sm leading-snug font-medium after:absolute after:inset-0 group-hover:underline focus-visible:outline-none group-focus-within:underline"
            >
              <Tag tag={n.tag} />
              {n.title}
            </Link>
            <CategoryLabel slug={n.category} />
          </div>
        </li>
      ))}
    </ol>
  );
}

/**
 * Dòng tin ở trang danh sách (Gđ 16, ADR G16-5): ô ngày lớn bên trái · nhãn chuyên mục chấm màu + tiêu đề + sapo bên phải.
 * KHÔNG ảnh từng tin: 48 tin chỉ có 8 chuyên mục (ảnh sẽ lặp), ảnh scan/QR của PĐT làm danh sách lộn xộn — ảnh nằm ở dải
 * đầu trang (theo chuyên mục) và bìa trang chi tiết; ảnh scan chỉ trong nội dung bài.
 */
export function NewsRow({ n }: { n: NewsListItem }) {
  return (
    <article data-news-row className="group relative flex gap-4 py-5 sm:gap-5">
      <DateBox iso={n.publishedAt} withYear />
      <div className="min-w-0 space-y-1.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <CategoryLabel slug={n.category} />
          <NewBadge publishedAt={n.publishedAt} />
        </div>
        <h2 className="text-lg leading-snug font-semibold text-balance sm:text-xl">
          <Link href={href(n)} className="after:absolute after:inset-0 group-hover:underline focus-visible:outline-none group-focus-within:underline">
            <Tag tag={n.tag} />
            {n.title}
          </Link>
        </h2>
        {n.excerpt && <p className="line-clamp-2 max-w-prose text-sm text-muted-foreground">{n.excerpt}</p>}
      </div>
    </article>
  );
}
