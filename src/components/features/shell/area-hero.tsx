import type { LucideIcon } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export type HeroStat = { icon: LucideIcon; label: string; value: React.ReactNode };

/**
 * DẢI CHÀO v4 dùng chung 3 khu vực (Gđ 15 — tách từ spike Tổng quan SV): gradient teal đậm (`--spotlight` →
 * `--spotlight-2`) + quầng sáng trang trí, lời chào là `<h1>` DUY NHẤT của trang (vùng `region` mang tên lời chào),
 * ≤ 3 ô số liệu (`<dl>`). Không có nút chính (giữ "1 nút chính mỗi màn").
 *
 * Tương phản (design-tokens.test): vùng tối → lớp `.inverse` (chữ phụ sáng, vòng focus TRẮNG); quầng dùng token CỐ ĐỊNH
 * `spotlight-glow` ≤ 25% (coral/primary đổi theo chế độ → không dùng); ô số liệu trắng 10% KHÔNG `backdrop-blur`
 * (red team #11 — blur chồng blur tốn GPU). Đã đo trường hợp chồng xấu nhất: quầng 25% + ô trắng 10%.
 * Hiệu ứng: quầng trôi 1 nhịp + vệt sáng quét 1 lần (≤ 5 s rồi dừng — WCAG 2.2.2, fx-css.test).
 */
export function AreaHero({
  kicker,
  title,
  intro,
  stats,
  children,
  id = "loi-chao",
  headingLevel = 1,
}: {
  kicker: React.ReactNode;
  title: React.ReactNode;
  intro?: React.ReactNode;
  stats?: HeroStat[];
  children?: React.ReactNode;
  id?: string;
  /** 2 = mẫu trình bày trong trang đã có h1 (`/he-thong-thiet-ke`) */
  headingLevel?: 1 | 2;
}) {
  const Heading = headingLevel === 1 ? "h1" : "h2";
  return (
    <section
      aria-labelledby={id}
      className="inverse fx-sheen relative isolate overflow-hidden rounded-3xl bg-gradient-to-br from-spotlight to-spotlight-2 p-6 text-spotlight-foreground shadow-lg sm:p-8 print:bg-none print:text-foreground print:shadow-none"
    >
      <div aria-hidden="true" className="fx-float pointer-events-none absolute -top-24 -right-16 -z-10 size-72 rounded-full bg-spotlight-glow/25 blur-3xl" />
      <div aria-hidden="true" className="fx-float-slow pointer-events-none absolute -bottom-28 left-1/3 -z-10 size-64 rounded-full bg-spotlight-glow/20 blur-3xl" />
      <div aria-hidden="true" className="fx-float pointer-events-none absolute top-1/3 -left-20 -z-10 size-56 rounded-full bg-spotlight-glow/15 blur-3xl" />
      <p className="text-sm text-spotlight-muted">{kicker}</p>
      <Heading id={id} className="mt-1 text-3xl font-bold tracking-tight text-balance sm:text-4xl">
        {title}
      </Heading>
      {intro && <p className="mt-2 max-w-2xl text-sm text-spotlight-muted">{intro}</p>}
      {stats && stats.length > 0 && (
        <dl className={cn("mt-6 grid gap-3", stats.length === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
          {stats.map(({ icon: Icon, label, value }) => (
            // điện thoại: 1 hàng nhãn – số (dải chào thấp hơn → việc gấp vẫn gần đầu trang); ≥ sm: ô đứng
            <div key={label} className="flex items-center justify-between gap-3 rounded-2xl bg-white/10 px-4 py-3 ring-1 ring-white/15 sm:block sm:p-4">
              <dt className="flex items-center gap-2 text-xs font-medium text-spotlight-muted">
                <Icon className="size-4" strokeWidth={1.75} aria-hidden="true" />
                {label}
              </dt>
              <dd className="min-w-0 text-right text-lg font-bold sm:mt-1.5 sm:text-left sm:text-2xl">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {children}
    </section>
  );
}

/**
 * Khung tải của trang TỔNG QUAN (loading.tsx của 3 khu vực): có sẵn hình dải chào tối → khi nội dung tới không chớp
 * từ khối xám sáng sang dải tối (red team #14). Tĩnh (không hiệu ứng trên dải), chỉ khối nhỏ nhấp nháy như skeleton thường.
 */
export function OverviewSkeleton({ stats = 3 }: { stats?: number }) {
  return (
    <div className="mx-auto w-full max-w-6xl space-y-5 p-4 sm:p-6" aria-busy="true" aria-label="Đang tải">
      <div className="rounded-3xl bg-gradient-to-br from-spotlight to-spotlight-2 p-6 shadow-lg sm:p-8">
        <div className="h-4 w-48 max-w-full rounded-full bg-white/10" />
        <div className="mt-3 h-9 w-72 max-w-full rounded-full bg-white/10" />
        {stats > 0 && (
          <div className={cn("mt-6 grid gap-3", stats === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
            {Array.from({ length: stats }, (_, i) => (
              <div key={i} className="h-20 rounded-2xl bg-white/10 ring-1 ring-white/15" />
            ))}
          </div>
        )}
      </div>
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 3 }, (_, i) => (
          <Skeleton key={i} className="h-40 rounded-2xl" />
        ))}
      </div>
      <Skeleton className="h-48 w-full rounded-2xl" />
    </div>
  );
}
