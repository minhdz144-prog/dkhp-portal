import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Masthead } from "@/components/brand/editorial";
import { NewsList, NewsListSkeleton } from "@/components/features/news/news-list";
import { NEWS_CATEGORIES } from "@/lib/news-categories";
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

// cacheComponents: đọc `params`/`searchParams` phải nằm trong <Suspense> để chuyển trang tức thì
export default function CategoryPage({ params, searchParams }: PageProps<"/thong-bao/[chuyenMuc]">) {
  return (
    <PageTransition>
      <div className="mx-auto max-w-7xl space-y-6 px-4 py-10 sm:px-6">
        <Suspense fallback={<NewsListSkeleton />}>
          <Content params={params} searchParams={searchParams} />
        </Suspense>
      </div>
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
      <Masthead
        edition="Ntt.site · Bản tin đào tạo · Chuyên mục"
        title={category.name}
        lead="Nguồn: Phòng Quản lý Đào tạo – Trường ĐH Nguyễn Tất Thành."
      />
      <NewsList category={category.slug} q={q} page={page} />
    </>
  );
}
