import { ArrowLeft, ExternalLink, Paperclip } from "lucide-react";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Kicker } from "@/components/brand/editorial";
import { NewBadge } from "@/components/features/news/new-badge";
import { StoryHeadline } from "@/components/features/news/news-story";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDateVN } from "@/lib/datetime";
import { newsCategoryName } from "@/lib/news-categories";
import { newsCategoryImage } from "@/lib/public-images";
import { getNewsBySlug, relatedNews } from "@/server/services/public.service";
import { NTT_SOURCE_NAME } from "@/types/ntt-data";
import { PageTransition } from "@/components/features/shell/page-transition";

export async function generateMetadata({ params }: PageProps<"/thong-bao/bai/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const news = await getNewsBySlug(slug);
  return { title: news?.title ?? "Thông báo", description: news?.excerpt };
}

/**
 * CHI TIẾT THÔNG BÁO — trình bày như một bài báo (Design v2, T5.02): nhãn chuyên mục, tiêu đề serif,
 * dòng nguồn kẻ ngang, khổ đọc ≤ 72 ký tự. Nội dung đã làm sạch theo allowlist lúc crawl (an toàn để render HTML).
 */
export default function NewsDetailPage({ params }: PageProps<"/thong-bao/bai/[slug]">) {
  return (
    <PageTransition>
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <Suspense
          fallback={
            <div className="mx-auto max-w-3xl space-y-4">
              <Skeleton className="h-6 w-40" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-96 w-full rounded-xl" />
            </div>
          }
        >
          <Article params={params} />
        </Suspense>
      </div>
    </PageTransition>
  );
}

async function Article({ params }: { params: PageProps<"/thong-bao/bai/[slug]">["params"] }) {
  const { slug } = await params;
  const news = await getNewsBySlug(slug);
  if (!news) notFound();
  const related = await relatedNews(news.category, news.slug);
  const cover = newsCategoryImage(news.category);

  return (
    // grid-cols-1 = minmax(0,1fr): KHÔNG để cột 1 tự giãn theo chữ dài không ngắt được (tên tệp, link, chuỗi &nbsp; của bài gốc)
    // → trước 02/12 trang tràn ngang trên điện thoại, Safari thu nhỏ trang, header/footer lộ khoảng đen bên phải
    <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_18rem]">
      <article className="mx-auto w-full max-w-3xl min-w-0">
        {/* Gđ 16: ảnh bìa = ảnh CHUYÊN MỤC (ảnh trường, ghi nguồn ở chân trang) — trang trí → alt=""; ảnh/scan của PĐT vẫn ở
            trong nội dung bên dưới (đó là nội dung gốc) */}
        <div data-news-cover className="relative mb-6 aspect-[21/9] overflow-hidden rounded-2xl bg-surface-muted">
          <Image src={cover.file} alt="" fill sizes="(min-width: 768px) 48rem, 100vw" loading="eager" fetchPriority="high" className="object-cover" style={{ objectPosition: cover.position }} />
        </div>
        <Link
          href={`/thong-bao/${news.category}`}
          className="inline-flex items-center gap-1.5 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft className="size-3.5 text-coral-text" aria-hidden="true" />
          <Kicker as="span">{newsCategoryName(news.category)}</Kicker>
        </Link>
        <h1 className="mt-3 text-3xl leading-[1.15] font-semibold text-balance sm:text-4xl">
          {news.tag && news.tag.trim().toUpperCase() !== "THÔNG BÁO" && <span className="mr-2 align-middle font-sans text-sm font-bold tracking-wide text-coral-text uppercase">[{news.tag}]</span>}
          {news.title}
        </h1>

        {/* Bắt buộc: ghi nguồn + liên kết bài gốc (đạo đức dữ liệu — docs/DESIGN.md mục 1). Kiểu "dòng tác giả" của báo */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-y py-3 text-sm">
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>
              Nguồn: <strong>{news.sourceName ?? NTT_SOURCE_NAME}</strong>
            </span>
            <span aria-hidden="true" className="text-rule">
              |
            </span>
            <time dateTime={news.publishedAt} className="text-muted-foreground tabular-nums">
              {formatDateVN(new Date(news.publishedAt))}
            </time>
            <NewBadge publishedAt={news.publishedAt} />
          </span>
          {news.sourceUrl && (
            <Button variant="outline" size="sm" render={<a href={news.sourceUrl} target="_blank" rel="noopener noreferrer" />}>
              Xem bài gốc <ExternalLink className="size-3.5" aria-hidden="true" />
            </Button>
          )}
        </div>

        {news.thumbnail && !news.contentHtml.includes(news.thumbnail) && (
          <div className="relative mt-6 aspect-[16/9] overflow-hidden rounded-sm bg-surface-muted">
            <Image src={news.thumbnail} alt="" fill sizes="(min-width: 768px) 768px, 100vw" className="object-contain" />
          </div>
        )}

        {news.contentHtml ? (
          /* HTML đã làm sạch theo allowlist lúc crawl (scripts/crawl/sanitize.ts, có unit test XSS) → an toàn */
          <div className="prose-news mt-6" dangerouslySetInnerHTML={{ __html: news.contentHtml }} />
        ) : (
          <p className="mt-6 text-muted-foreground">Bài viết không có nội dung văn bản — xem bài gốc để biết chi tiết.</p>
        )}

        {news.attachments.length > 0 && (
          <section aria-labelledby="dinh-kem" className="mt-8 border-t-2 border-foreground pt-3">
            <h2 id="dinh-kem" className="mb-2 flex items-center gap-2 text-sm font-semibold">
              <Paperclip className="size-4" aria-hidden="true" /> Tệp đính kèm (trang gốc)
            </h2>
            <ul className="space-y-1.5 text-sm">
              {news.attachments.map((a) => (
                <li key={a.url}>
                  {/* Tên tệp của trường dài, nối bằng "_" (không có chỗ ngắt) → cho ngắt giữa chữ; biểu tượng không co */}
                  <a href={a.url} target="_blank" rel="noopener noreferrer" className="inline-flex max-w-full items-start gap-1 text-primary underline-offset-2 hover:underline">
                    <span className="min-w-0 [overflow-wrap:anywhere]">{a.name}</span>
                    <ExternalLink className="mt-[3px] size-3.5 shrink-0" aria-hidden="true" />
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}
      </article>

      {related.length > 0 && (
        <aside aria-labelledby="lien-quan" className="space-y-4 lg:border-l lg:pl-8">
          <h2 id="lien-quan" className="border-b-2 border-foreground pb-2 text-xl font-semibold">
            Cùng chuyên mục
          </h2>
          <ul className="divide-y">
            {related.map((r) => (
              <li key={r.slug} className="py-3 first:pt-0">
                <StoryHeadline n={r} showKicker={false} size="sm" />
              </li>
            ))}
          </ul>
        </aside>
      )}
    </div>
  );
}
