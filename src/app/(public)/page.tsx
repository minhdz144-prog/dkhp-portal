import { ArrowRight, Building2, FileText, Route } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { CountUp } from "@/components/features/common/count-up";
import { HeroCarousel } from "@/components/features/public/hero-carousel";
import { QuickGuide } from "@/components/features/guide/quick-guide";
import { BriefList, LeadStory, StoryHeadline } from "@/components/features/news/news-story";
import { PeriodStatus } from "@/components/features/news/period-status";
import { PeriodTimeline } from "@/components/features/news/period-timeline";
import { bentoCell } from "@/components/features/shell/area-overview";
import { PageTransition } from "@/components/features/shell/page-transition";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { HERO_SLIDES } from "@/lib/home-hero";
import { NEWS_CATEGORIES } from "@/lib/news-categories";
import { cn } from "@/lib/utils";
import { currentRegistrationPeriods, latestNewsByCategory, listFaculties, listPrograms, listRegulations } from "@/server/services/public.service";

const lookups = [
  { href: "/chuong-trinh-dao-tao", title: "Chương trình đào tạo", text: "Bản đồ học phần theo học kỳ: tín chỉ, tiên quyết, môn nào mở khóa môn nào.", icon: Route, unit: "chương trình" },
  { href: "/van-ban-quy-dinh", title: "Văn bản, quy định", text: "Quy chế đào tạo tín chỉ của Trường và văn bản của Bộ GD&ĐT.", icon: FileText, unit: "văn bản" },
  { href: "/khoa-vien", title: "Khoa / Viện", text: "Đơn vị đào tạo, ngành trực thuộc và chương trình của từng ngành.", icon: Building2, unit: "đơn vị đào tạo" },
] as const;
type LookupHref = (typeof lookups)[number]["href"];

const moreLink = "inline-flex items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * TRANG CHỦ — cổng thông tin hiện đại (v3, T7.05; v2 là "trang nhất báo"):
 * SLIDE ĐẦU TRANG (24/11, kiểu EduTalk — `HeroCarousel`, H1 duy nhất) → THANH LỊCH ĐĂNG KÝ (việc gấp, nút chính duy
 * nhất, đè mép dưới dải slide) → tin nổi bật + tin mới → chuyên mục dạng chip + tin mới nhất mỗi chuyên mục → tra cứu.
 * T8.03: "Xem nhanh cách dùng" (video hướng dẫn, sau "Tin mới") + số đếm ở 3 thẻ Tra cứu (máy chủ render SỐ THẬT —
 * cùng nguồn với các trang CTĐT / Văn bản / Khoa-Viện; chỉ đếm lên ở trình duyệt khi cuộn tới).
 * Dữ liệu đọc qua hàm `'use cache'`; mọi thứ phụ thuộc giờ hiện tại (trạng thái đợt, vị trí hôm nay, badge "Mới") tính ở trình duyệt.
 */
export default function Home() {
  return (
    <PageTransition>
      <HeroCarousel slides={HERO_SLIDES} />
      <div className="mx-auto max-w-7xl space-y-10 px-4 pb-8 sm:px-6 lg:pb-10">
        {/* Việc gấp (T7.05) — 24/11: thanh nổi đè mép dưới dải slide (ảnh ở nửa phải không bị thẻ che), vẫn trên mép gấp */}
        <section
          aria-labelledby="lich-dang-ky"
          className={cn(bentoCell, "relative -mt-10 grid gap-4 shadow-md lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center lg:gap-8")}
        >
          <div className="space-y-3">
            <h2 id="lich-dang-ky" className="text-sm font-medium text-muted-foreground">
              Lịch đăng ký học phần
            </h2>
            <Suspense fallback={<Skeleton className="h-24" />}>
              <RegistrationPeriods />
            </Suspense>
          </div>
          <Button className="w-full lg:w-auto lg:px-6" render={<Link href="/sinh-vien/dang-ky-hoc-phan" />}>
            Đăng nhập để đăng ký <ArrowRight className="size-4" aria-hidden="true" />
          </Button>
        </section>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <section aria-labelledby="tin-chinh" className={cn(bentoCell, "space-y-4")}>
            <h2 id="tin-chinh" className="text-base font-semibold">
              Tin nổi bật
            </h2>
            <Suspense fallback={<FrontSkeleton />}>
              <FrontPage />
            </Suspense>
          </section>

          <section aria-labelledby="tin-van" className={cn(bentoCell, "space-y-4")}>
            <div className="flex items-baseline justify-between">
              <h2 id="tin-van" className="text-base font-semibold">
                Tin mới
              </h2>
              <Link href="/thong-bao" className={moreLink}>
                Xem thông báo
              </Link>
            </div>
            <Suspense fallback={<Skeleton className="h-72" />}>
              <Briefs />
            </Suspense>
          </section>
        </div>

        <QuickGuide />

        <section aria-labelledby="chuyen-muc" className="space-y-4">
          <div className="flex items-baseline justify-between">
            <h2 id="chuyen-muc" className="text-xl font-semibold tracking-tight">
              Theo chuyên mục
            </h2>
            <Link href="/thong-bao" className={moreLink}>
              Tất cả thông báo <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </div>
          <nav aria-label="Chuyên mục thông báo">
            <ul className="flex flex-wrap gap-2">
              {NEWS_CATEGORIES.map((c) => (
                <li key={c.slug}>
                  <Link
                    href={`/thong-bao/${c.slug}`}
                    className="inline-flex h-9 items-center rounded-full border bg-surface px-3 text-sm font-medium transition-colors hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {c.name}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <Suspense fallback={<Skeleton className="h-48" />}>
            <ByCategory />
          </Suspense>
        </section>

        <section aria-labelledby="tra-cuu" className="space-y-4">
          <h2 id="tra-cuu" className="text-xl font-semibold tracking-tight">
            Tra cứu
          </h2>
          {/* KHÔNG <Suspense>: 2 hàm "use cache" → nằm trong HTML tĩnh ngay từ máy chủ, tắt JS vẫn thấy số (trong Suspense
              ở chế độ dev, nội dung stream sau cần JS mới hiện — E2E bắt được) */}
          <LookupCardsWithCounts />
        </section>
      </div>
    </PageTransition>
  );
}

/** 3 thẻ Tra cứu; có `counts` thì thêm dòng số (đếm lên khi cuộn tới). */
function LookupCards({ counts }: { counts?: Record<LookupHref, number> }) {
  return (
    <ul className="grid gap-4 md:grid-cols-3">
      {lookups.map(({ href, title, text, icon: Icon, unit }) => (
        <li key={href} className={cn(bentoCell, "group relative flex gap-4 transition-shadow hover:shadow-md")}>
          <Icon className="mt-0.5 size-6 shrink-0 text-primary" strokeWidth={1.75} aria-hidden="true" />
          <div>
            <Link href={href} className="font-semibold after:absolute after:inset-0 group-hover:underline focus-visible:outline-none group-focus-within:underline">
              {title}
            </Link>
            <p className="mt-1 text-sm text-muted-foreground">{text}</p>
            {counts && (
              <p className="mt-3 text-sm text-muted-foreground">
                <span className="text-2xl font-semibold tracking-tight text-foreground">
                  <CountUp value={counts[href]} />
                </span>{" "}
                {unit}
              </p>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

/**
 * Số chỉ để trang trí: API lỗi → vẫn hiện 3 thẻ (không số) thay vì làm hỏng cả trang chủ (review T8.03).
 * "76 chương trình" (không phải "ngành": 1 mã ngành có thể có nhiều chương trình — 58 mã).
 */
async function LookupCardsWithCounts() {
  const counts = await Promise.all([listPrograms(), listFaculties()]).then(
    ([programs, faculties]) => ({ "/chuong-trinh-dao-tao": programs.length, "/van-ban-quy-dinh": listRegulations().length, "/khoa-vien": faculties.length }),
    () => undefined,
  );
  return <LookupCards counts={counts} />;
}

async function FrontPage() {
  const { latest } = await latestNewsByCategory(3);
  const [lead, ...rest] = latest;
  if (!lead) return <p className="text-muted-foreground">Chưa có thông báo.</p>;
  return (
    <div className="space-y-5">
      <LeadStory n={lead} headingLevel={3} />
      <div className="grid gap-5 border-t pt-5 sm:grid-cols-2">
        {rest.slice(0, 2).map((n) => (
          <StoryHeadline key={n.slug} n={n} as="h3" />
        ))}
      </div>
    </div>
  );
}

async function Briefs() {
  const { latest } = await latestNewsByCategory(3);
  return <BriefList items={latest.slice(3, 9)} />;
}

/** Tin MỚI NHẤT của mỗi chuyên mục (1 tin/chuyên mục, 2 cột) — thay lưới 8 × 3 tin dày chữ của v2. */
async function ByCategory() {
  const { byCategory } = await latestNewsByCategory(3);
  const cats = NEWS_CATEGORIES.filter((c) => byCategory[c.slug]?.length);
  return (
    <ul className="grid gap-x-8 gap-y-1 sm:grid-cols-2">
      {cats.map((c) => (
        <li key={c.slug} className="border-b py-3">
          <p className="mb-1 text-xs font-medium text-muted-foreground">{c.name}</p>
          <StoryHeadline n={byCategory[c.slug][0]} showKicker={false} size="sm" as="h3" />
        </li>
      ))}
    </ul>
  );
}

async function RegistrationPeriods() {
  const { semesterName, periods } = await currentRegistrationPeriods();
  return (
    <div className="space-y-4 lg:grid lg:grid-cols-[minmax(0,13rem)_minmax(0,1fr)] lg:items-center lg:gap-8 lg:space-y-0">
      <p className="text-lg leading-tight font-semibold">{semesterName ?? "Chưa có học kỳ hiện tại"}</p>
      {periods.length === 0 ? (
        <p className="text-sm text-muted-foreground">Chưa có đợt đăng ký.</p>
      ) : (
        <ul className="space-y-5">
          {periods.map((p) => (
            <li key={p.id} className="space-y-3">
              <p className="flex items-start justify-between gap-2 text-sm font-medium">
                <span>
                  {p.name}
                  <span className="block text-xs font-normal text-muted-foreground">{p.cohorts.length ? `Khóa ${p.cohorts.join(", ")}` : "Mọi khóa"}</span>
                </span>
                <span className="shrink-0 whitespace-nowrap">
                  <PeriodStatus openAt={p.openAt} closeAt={p.closeAt} />
                </span>
              </p>
              <PeriodTimeline openAt={p.openAt} cancelDeadline={p.cancelDeadline} closeAt={p.closeAt} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function FrontSkeleton() {
  return (
    <div className="grid gap-4 sm:grid-cols-[14rem_minmax(0,1fr)]" aria-hidden="true">
      <Skeleton className="h-40 w-full rounded-lg" />
      <div className="space-y-3">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-7 w-4/5" />
        <Skeleton className="h-4 w-full" />
      </div>
    </div>
  );
}
