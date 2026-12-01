import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { TodayLine } from "@/components/brand/today-line";
import { NewsList, NewsListSkeleton } from "@/components/features/news/news-list";
import { PageHero } from "@/components/features/public/page-hero";
import { NEWS_CATEGORIES } from "@/lib/news-categories";
import { NEWS_CATEGORY_IMAGE } from "@/lib/public-images";
import { newsQuerySchema } from "@/validations/news";
import { PageTransition } from "@/components/features/shell/page-transition";

/** Chuyên mục cố định → sinh sẵn lúc build; chuyên mục lạ → notFound() (404). */
export function generateStaticParams() {
  return NEWS_CATEGORIES.map((c) => ({ chuyenMuc: c.slug }));
}

export async function generateMetadata({ params }: PageProps<"/thong-bao/[chuyenMuc]">): Promise<Metadata> {
  const { chuyenMuc } = await params;
  return { title: NEWS_CATEGORIES.find((c) => c.slug === chuyenMuc)?.name ?? "Thông báo" };
}

// cacheComponents: đọc `params`/`searchParams` phải nằm trong <Suspense> để chuyển trang tức thì.
// Gđ 16: dải ảnh đầu trang đổi theo chuyên mục (cần `params`) → nằm TRONG Suspense cùng danh sách (stream, cần JS — giới hạn
// có từ trước, plan Validation Session 1); khung chờ có sẵn dải tối cùng chiều cao → không xô trang khi nội dung tới.
export default function CategoryPage({ params, searchParams }: PageProps<"/thong-bao/[chuyenMuc]">) {
  return (
    <PageTransition>
      <Suspense
        fallback={
          <>
            <div className="bg-hero lg:h-[17rem]" aria-hidden="true">
              <div className="aspect-[16/7] sm:aspect-[16/6] lg:hidden" />
              <div className="h-40 lg:hidden" />
            </div>
            <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
              <NewsListSkeleton />
            </div>
          </>
        }
      >
        <Content params={params} searchParams={searchParams} />
      </Suspense>
    </PageTransition>
  );
}

async function Content({ params, searchParams }: Pick<PageProps<"/thong-bao/[chuyenMuc]">, "params" | "searchParams">) {
  const { chuyenMuc } = await params;
  const category = NEWS_CATEGORIES.find((c) => c.slug === chuyenMuc);
  if (!category) notFound();
  const { q, page } = newsQuerySchema.parse(await searchParams);
  return (
    <>
      <PageHero
        kicker={
          <>
            <span>Ntt.site · Bản tin đào tạo · Chuyên mục</span>
            <TodayLine className="tabular-nums before:mr-2 before:content-['·'] empty:hidden" />
          </>
        }
        title={category.name}
        description="Nguồn: Phòng Quản lý Đào tạo – Trường ĐH Nguyễn Tất Thành."
        image={NEWS_CATEGORY_IMAGE[category.slug]}
      />
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
        <NewsList category={category.slug} q={q} page={page} />
      </div>
    </>
  );
}
