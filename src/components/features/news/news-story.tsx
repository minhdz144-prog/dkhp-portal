import Image from "next/image";
import Link from "next/link";
import { Kicker } from "@/components/brand/editorial";
import { formatDateVN } from "@/lib/datetime";
import { newsCategoryName } from "@/lib/news-categories";
import { cn } from "@/lib/utils";
import type { NewsListItem } from "@/server/services/public.service";
import { NewBadge } from "./new-badge";
import { NewsCover } from "./news-cover";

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

/** Ảnh tin: ảnh thật nếu có, không thì ảnh bìa chữ. */
function Visual({ n, sizes, className, priority, cover = "md" }: { n: NewsListItem; sizes: string; className?: string; priority?: boolean; cover?: "md" | "lg" }) {
  return (
    <div className={cn("relative overflow-hidden bg-surface-muted", className)}>
      {n.thumbnail ? (
        <Image src={n.thumbnail} alt="" fill sizes={sizes} className="object-cover" priority={priority} />
      ) : (
        <NewsCover category={n.category} publishedAt={n.publishedAt} text={n.excerpt} size={cover} className="absolute inset-0" />
      )}
    </div>
  );
}

/**
 * Tin nổi bật (v3, T7.05): thẻ ngang — ảnh/bìa chữ GỌN (≤ 160px cao) bên trái, nhãn + tiêu đề + sapo bên phải.
 * (v2 là ảnh 16:9 cao ~300px kiểu "tin đầu trang" của báo.)
 */
export function LeadStory({ n, headingLevel = 2 }: { n: NewsListItem; headingLevel?: 2 | 3 }) {
  const H = headingLevel === 2 ? "h2" : "h3";
  return (
    <article className="group relative grid gap-4 sm:grid-cols-[14rem_minmax(0,1fr)]">
      <Visual n={n} sizes="(min-width: 640px) 14rem, 100vw" className="aspect-[16/9] rounded-lg sm:aspect-auto sm:h-40" priority cover="md" />
      <div className="min-w-0 space-y-2">
      <Kicker>{newsCategoryName(n.category)}</Kicker>
      <H className="text-xl leading-snug font-semibold text-balance">
        <Link href={href(n)} className="after:absolute after:inset-0 group-hover:underline focus-visible:outline-none group-focus-within:underline">
          <Tag tag={n.tag} />
          {n.title}
        </Link>
      </H>
      {n.excerpt && <p className="line-clamp-2 max-w-prose text-sm text-muted-foreground">{n.excerpt}</p>}
      <Dateline n={n} />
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

/** Tin vắn: cột ngày "04/11" bên trái, tiêu đề bên phải, kẻ giữa các dòng. */
export function BriefList({ items, className }: { items: NewsListItem[]; className?: string }) {
  return (
    <ol className={cn("divide-y", className)}>
      {items.map((n) => {
        const [d, m] = formatDateVN(new Date(n.publishedAt)).split("/");
        return (
          <li key={n.slug} className="group relative flex gap-3 py-3 first:pt-0">
            <time dateTime={n.publishedAt} className="w-11 shrink-0 text-lg leading-none font-semibold text-muted-foreground tabular-nums">
              {d}
              <span className="block text-xs font-normal">th{m}</span>
            </time>
            <Link href={href(n)} className="text-sm leading-snug font-medium after:absolute after:inset-0 group-hover:underline focus-visible:outline-none group-focus-within:underline">
              <Tag tag={n.tag} />
              {n.title}
            </Link>
          </li>
        );
      })}
    </ol>
  );
}

/** Dòng tin ở trang danh sách: ngày · nhãn + tiêu đề + sapo · ảnh nhỏ (ảnh thật hoặc bìa chữ). */
export function NewsRow({ n }: { n: NewsListItem }) {
  return (
    <article className="group relative grid gap-4 py-5 sm:grid-cols-[minmax(0,1fr)_11rem]">
      <div className="space-y-2">
        {/* div (không phải p): Dateline là <p> — p lồng p là HTML sai → lỗi hydration (đã gặp) */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Kicker as="span" className="text-[10px]">
            {newsCategoryName(n.category)}
          </Kicker>
          <Dateline n={n} />
        </div>
        <h2 className="text-xl leading-snug font-semibold text-balance">
          <Link href={href(n)} className="after:absolute after:inset-0 group-hover:underline focus-visible:outline-none group-focus-within:underline">
            <Tag tag={n.tag} />
            {n.title}
          </Link>
        </h2>
        {n.excerpt && <p className="line-clamp-2 text-sm text-muted-foreground">{n.excerpt}</p>}
      </div>
      <Visual n={n} sizes="11rem" className="hidden aspect-[4/3] rounded-sm sm:block" />
    </article>
  );
}
