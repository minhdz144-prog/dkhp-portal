import type { Metadata } from "next";
import { Suspense } from "react";
import { TodayLine } from "@/components/brand/today-line";
import { NewsList, NewsListSkeleton } from "@/components/features/news/news-list";
import { PageHero } from "@/components/features/public/page-hero";
import { PAGE_IMAGE } from "@/lib/public-images";
import { newsQuerySchema } from "@/validations/news";
import { PageTransition } from "@/components/features/shell/page-transition";

export const metadata: Metadata = { title: "Thông báo" };

/**
 * THÔNG BÁO — khung tĩnh hiện ngay (dải ảnh đầu trang Gđ 16 — NGOÀI Suspense: tắt JS vẫn thấy); danh sách (phụ thuộc
 * ?q=&page=) stream trong Suspense, dữ liệu đã cache.
 */
export default function NewsPage({ searchParams }: PageProps<"/thong-bao">) {
  return (
    <PageTransition>
      <PageHero
        kicker={
          <>
            <span>Ntt.site · Bản tin đào tạo</span>
            <TodayLine className="tabular-nums before:mr-2 before:content-['·'] empty:hidden" />
          </>
        }
        title="Thông báo đào tạo"
        description="Nguồn: Phòng Quản lý Đào tạo – Trường ĐH Nguyễn Tất Thành (dữ liệu công khai, mỗi tin có liên kết bài gốc)."
        image={PAGE_IMAGE["thong-bao"]}
      />
      <div className="mx-auto max-w-7xl space-y-6 px-4 py-10 sm:px-6">
        <Suspense fallback={<NewsListSkeleton />}>
          <Content searchParams={searchParams} />
        </Suspense>
      </div>
    </PageTransition>
  );
}

async function Content({ searchParams }: { searchParams: PageProps<"/thong-bao">["searchParams"] }) {
  const { q, page } = newsQuerySchema.parse(await searchParams);
  return <NewsList category={null} q={q} page={page} />;
}
