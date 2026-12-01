import Image from "next/image";
import { PUBLIC_IMAGES, type ImageKey } from "@/lib/public-images";
import { cn } from "@/lib/utils";

/**
 * DẢI ẢNH ĐẦU TRANG CÔNG KHAI (Gđ 16, T16.01) — bản thu nhỏ của slide trang chủ, dùng LẠI đúng cách đã đo tương phản:
 * - Máy tính (≥ lg): chữ ở cột trái trên nền `bg-hero` ĐẶC; ảnh nửa phải `.hero-photo` trong suốt tới 20% rồi rõ dần tới
 *   55% → chữ không bao giờ nằm trên phần ảnh đã hiện (E2E đo như `home-hero.spec`).
 * - Điện thoại: ảnh thành dải 16:7 phía TRÊN, mép dưới mờ vào nền; chữ bên dưới trên nền đặc.
 * - Không token/cặp màu mới: `--hero*` (đã đo ở design-tokens.test) + lớp `.inverse` (chữ phụ sáng, viền, vòng focus TRẮNG
 *   cho liên kết/ô nhập con).
 * - Ảnh là TRANG TRÍ (nội dung nằm ở h1) → `alt=""`; là ảnh LCP của trang → `loading="eager"` + `fetchPriority="high"`.
 * Server Component tĩnh: trang vẫn `○` khi build; tắt JS vẫn thấy ảnh + chữ.
 */
export function PageHero({
  kicker,
  title,
  description,
  image,
  children,
  className,
}: {
  kicker?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  image: ImageKey;
  /** Phần thêm dưới mô tả (dòng ngày, thanh chuyên mục…). */
  children?: React.ReactNode;
  className?: string;
}) {
  const img = PUBLIC_IMAGES[image];
  return (
    <section data-page-hero className={cn("inverse relative isolate overflow-hidden bg-hero text-hero-foreground", className)}>
      <div
        data-hero-photo
        aria-hidden="true"
        className="hero-photo relative aspect-[16/7] sm:aspect-[16/6] lg:absolute lg:inset-y-0 lg:right-0 lg:aspect-auto lg:w-1/2 xl:w-[55%]"
      >
        <Image
          src={img.file}
          alt=""
          fill
          sizes="(min-width: 1280px) 55vw, (min-width: 1024px) 50vw, 100vw"
          loading="eager"
          fetchPriority="high"
          className="object-cover"
          style={{ objectPosition: img.position }}
        />
      </div>
      <div className="relative mx-auto max-w-7xl px-4 pt-2 pb-8 sm:px-6 lg:flex lg:min-h-[17rem] lg:items-center lg:py-12">
        <div data-hero-text className="w-full lg:max-w-[34rem]">
          {kicker && <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-hero-muted">{kicker}</p>}
          <h1 className="mt-2 text-3xl leading-tight font-bold tracking-tight text-balance sm:text-4xl">{title}</h1>
          {description && <p className="mt-3 max-w-2xl text-sm text-hero-muted sm:text-base">{description}</p>}
          {children}
        </div>
      </div>
    </section>
  );
}
