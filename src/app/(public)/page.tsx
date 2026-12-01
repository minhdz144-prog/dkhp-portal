import { ArrowRight } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { CountUp } from "@/components/features/common/count-up";
import { HeroCarousel } from "@/components/features/public/hero-carousel";
import { SectionHeading } from "@/components/features/public/section-heading";
import { QuickGuide } from "@/components/features/guide/quick-guide";
import { BriefList, LeadStory } from "@/components/features/news/news-story";
import { PeriodStatus } from "@/components/features/news/period-status";
import { PeriodTimeline } from "@/components/features/news/period-timeline";
import { bentoCell } from "@/components/features/shell/area-overview";
import { PageTransition } from "@/components/features/shell/page-transition";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { HERO_SLIDES } from "@/lib/home-hero";
import { PAGE_IMAGE, PUBLIC_IMAGES } from "@/lib/public-images";
import { cn } from "@/lib/utils";
import { currentRegistrationPeriods, latestNewsByCategory, listFaculties, listPrograms, listRegulations } from "@/server/services/public.service";

// Gđ 16: mỗi thẻ có ảnh — CÙNG ảnh với dải đầu của trang đích (nhất quán khi bấm sang)
const lookups = [
  { href: "/chuong-trinh-dao-tao", title: "Chương trình đào tạo", text: "Bản đồ học phần theo học kỳ: tín chỉ, tiên quyết, môn nào mở khóa môn nào.", image: PAGE_IMAGE.ctdt, unit: "chương trình" },
  { href: "/van-ban-quy-dinh", title: "Văn bản, quy định", text: "Quy chế đào tạo tín chỉ của Trường và văn bản của Bộ GD&ĐT.", image: PAGE_IMAGE["van-ban"], unit: "văn bản" },
  { href: "/khoa-vien", title: "Khoa / Viện", text: "Đơn vị đào tạo, ngành trực thuộc và chương trình của từng ngành.", image: PAGE_IMAGE["khoa-vien"], unit: "đơn vị đào tạo" },
] as const;
type LookupHref = (typeof lookups)[number]["href"];

const moreLink = "inline-flex items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * TRANG CHỦ — cổng thông tin hiện đại (v3, T7.05; v2 là "trang nhất báo"):
 * SLIDE ĐẦU TRANG (24/11, kiểu EduTalk — `HeroCarousel`, H1 duy nhất) → THANH LỊCH ĐĂNG KÝ (việc gấp, nút chính duy
 * nhất, đè mép dưới dải slide) → TIN TỨC → XEM NHANH CÁCH DÙNG (dải nền khác màu) → TRA CỨU.
 * Gđ 16 (góp ý GVHD 01/12 "rối, toàn chữ"): 4 khối h2; tin tức gộp 1 khối (trước hiện 3 lần: Tin nổi bật · Tin mới · Theo
 * chuyên mục), tin nổi bật + 3 thẻ Tra cứu có ẢNH trường (danh mục `PUBLIC_IMAGES`, ghi nguồn ở chân trang).
 * T8.03: "Xem nhanh cách dùng" (video hướng dẫn, sau "Tin mới") + số đếm ở 3 thẻ Tra cứu (máy chủ render SỐ THẬT —
 * cùng nguồn với các trang CTĐT / Văn bản / Khoa-Viện; chỉ đếm lên ở trình duyệt khi cuộn tới).
 * Dữ liệu đọc qua hàm `'use cache'`; mọi thứ phụ thuộc giờ hiện tại (trạng thái đợt, vị trí hôm nay, badge "Mới") tính ở trình duyệt.
 */
export default function Home() {
  return (
    <PageTransition>
      <HeroCarousel slides={HERO_SLIDES} />
      <div className="mx-auto max-w-7xl space-y-12 px-4 sm:px-6">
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

        <section aria-labelledby="tin-tuc" className="space-y-5">
          <SectionHeading
            id="tin-tuc"
            title="Tin tức"
            description="Thông báo mới nhất của Phòng Quản lý Đào tạo — lịch học, học phí, tốt nghiệp, tuyển sinh."
            action={
              <Link href="/thong-bao" className={moreLink}>
                Xem thông báo <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            }
          />
          <Suspense fallback={<NewsSkeleton />}>
            <NewsBlock />
          </Suspense>
        </section>
      </div>

      {/* Nhịp nền (Gđ 16): khối video hướng dẫn nằm trên dải tràn ngang khác màu → tách rõ "tin" và "tra cứu" */}
      <div className="mt-12 border-y bg-surface-muted/70 py-10">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <QuickGuide />
        </div>
      </div>

      <div className="mx-auto max-w-7xl px-4 pt-12 pb-8 sm:px-6 lg:pb-10">
        <section aria-labelledby="tra-cuu" className="space-y-5">
          <SectionHeading id="tra-cuu" title="Tra cứu" description="Chương trình đào tạo, văn bản quy định và đơn vị đào tạo của Trường." />
          {/* KHÔNG <Suspense>: 2 hàm "use cache" → nằm trong HTML tĩnh ngay từ máy chủ, tắt JS vẫn thấy số (trong Suspense
              ở chế độ dev, nội dung stream sau cần JS mới hiện — E2E bắt được) */}
          <LookupCardsWithCounts />
        </section>
      </div>
    </PageTransition>
  );
}

/** 3 thẻ Tra cứu (Gđ 16: ảnh trên đầu — trang trí, `alt=""`); có `counts` thì thêm dòng số (đếm lên khi cuộn tới). */
function LookupCards({ counts }: { counts?: Record<LookupHref, number> }) {
  return (
    <ul className="grid gap-5 md:grid-cols-3">
      {lookups.map(({ href, title, text, image, unit }) => {
        const img = PUBLIC_IMAGES[image];
        return (
          <li key={href} className={cn(bentoCell, "group relative flex flex-col overflow-hidden p-0")}>
            <div className="relative aspect-[16/9] overflow-hidden bg-surface-muted">
              <Image
                src={img.file}
                alt=""
                fill
                sizes="(min-width: 768px) 30vw, 100vw"
                className="object-cover transition-transform duration-500 group-hover:scale-[1.03] motion-reduce:transition-none"
                style={{ objectPosition: img.position }}
              />
            </div>
            <div className="flex flex-1 flex-col p-5">
              <Link href={href} className="text-lg font-semibold after:absolute after:inset-0 group-hover:underline focus-visible:outline-none group-focus-within:underline">
                {title}
              </Link>
              <p className="mt-1 text-sm text-muted-foreground">{text}</p>
              {counts && (
                <p className="mt-auto pt-3 text-sm text-muted-foreground">
                  <span className="text-2xl font-semibold tracking-tight text-foreground">
                    <CountUp value={counts[href]} />
                  </span>{" "}
                  {unit}
                </p>
              )}
            </div>
          </li>
        );
      })}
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

/** 6 tin MỚI NHẤT, mỗi tin 1 lần: tin đầu có ảnh chuyên mục lớn, 5 tin sau dạng hàng gọn (ô ngày + nhãn chuyên mục). */
async function NewsBlock() {
  const { latest } = await latestNewsByCategory(3);
  const [lead, ...rest] = latest.slice(0, 6);
  if (!lead) return <p className="text-muted-foreground">Chưa có thông báo.</p>;
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
      <LeadStory n={lead} headingLevel={3} />
      <div className={cn(bentoCell, "space-y-4 sm:p-6")}>
        <h3 className="text-sm font-semibold text-muted-foreground">Tin mới khác</h3>
        <BriefList items={rest} />
      </div>
    </div>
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

function NewsSkeleton() {
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]" aria-hidden="true">
      <Skeleton className="aspect-[16/12] w-full rounded-2xl" />
      <div className="space-y-4">
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className="h-14 w-full" />
        ))}
      </div>
    </div>
  );
}
