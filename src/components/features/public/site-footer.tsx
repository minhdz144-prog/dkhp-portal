import { ExternalLink, Mail, MapPin, Phone } from "lucide-react";
import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { CookieSettingsButton } from "@/components/features/consent/cookie-settings-button";
import { PUBLIC_NAV } from "@/lib/public-nav";
import type { NttSite } from "@/types/ntt-data";
import siteData from "../../../../data/ntt/site.json";

const site = siteData as NttSite;

/** Liên kết ra website khác của trường (LMS, thư viện, cẩm nang…) — lấy từ menu "Sinh viên" của trang gốc. */
const externalLinks = [
  { label: "Phòng Quản lý Đào tạo (trang chính thức)", url: site.sourceUrl },
  ...(site.menu.find((m) => m.label === "Sinh viên")?.children ?? [])
    .filter((c): c is typeof c & { url: string } => Boolean(c.url))
    .map((c) => ({ label: c.label, url: c.url })),
];

const headingClass = "mb-3 text-sm font-semibold text-foreground";
const linkClass =
  "rounded-sm text-sm text-muted-foreground transition-colors hover:text-foreground hover:underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Footer: thông tin liên hệ THẬT (từ data/ntt/site.json), liên kết, câu "cổng độc lập — không phải trang chính thức" (T7.07). */
export function SiteFooter() {
  return (
    // v3 (T7.02): gọn 3 cột (thương hiệu + liên hệ · liên kết Ntt.site · liên kết trường), mặt trắng tách khỏi nền
    // v4 (Gđ 15): chân trang TỐI (lớp .inverse — chữ phụ sáng, viền, vòng focus trắng đo ở design-tokens.test)
    <footer className="inverse mt-16 bg-sidebar text-sidebar-foreground print:bg-transparent print:text-foreground">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-10 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr]">
        <div className="space-y-4">
          <Logo withTagline />
          <p className="max-w-md text-sm text-muted-foreground">
            Cổng thông tin đào tạo và đăng ký học phần trực tuyến dành cho sinh viên, giảng viên Trường ĐH Nguyễn Tất
            Thành.
          </p>
          <h2 className={headingClass}>Liên hệ đào tạo</h2>
          <address className="space-y-2.5 text-sm text-muted-foreground not-italic">
            <p className="font-medium text-foreground">{site.contact.unit.join(" – ")}</p>
            {site.contact.hotline && (
              <p className="flex gap-2">
                <Phone className="mt-0.5 size-4 shrink-0 text-sidebar-primary" aria-hidden="true" />
                <span>
                  Hotline{" "}
                  <a href={`tel:${site.contact.hotline.replace(/\s/g, "")}`} className={`${linkClass} tabular-nums`}>
                    {site.contact.hotline}
                  </a>
                  {site.contact.hotlineNotes.length > 0 && (
                    <span className="block text-xs">{site.contact.hotlineNotes.join(" · ")}</span>
                  )}
                </span>
              </p>
            )}
            {site.contact.email && (
              <p className="flex gap-2">
                <Mail className="mt-0.5 size-4 shrink-0 text-sidebar-primary" aria-hidden="true" />
                <a href={`mailto:${site.contact.email}`} className={linkClass}>
                  {site.contact.email}
                </a>
              </p>
            )}
            {site.campuses.map((c) => (
              <p key={c.name} className="flex gap-2">
                <MapPin className="mt-0.5 size-4 shrink-0 text-sidebar-primary" aria-hidden="true" />
                <span>
                  <span className="font-medium text-foreground">{c.name}:</span> {c.address}
                </span>
              </p>
            ))}
          </address>
        </div>

        <nav aria-label="Liên kết trong Ntt.site">
          <h2 className={headingClass}>Ntt.site</h2>
          <ul className="space-y-2">
            {PUBLIC_NAV.filter((i) => i.href !== "/").map((item) => (
              <li key={item.href}>
                <Link href={item.href} className={linkClass}>
                  {item.label}
                </Link>
              </li>
            ))}
            <li>
              <Link href="/dang-nhap" className={linkClass}>
                Đăng nhập
              </Link>
            </li>
          </ul>
        </nav>

        <nav aria-label="Liên kết của trường">
          <h2 className={headingClass}>Liên kết của trường</h2>
          <ul className="space-y-2">
            {externalLinks.map((l) => (
              <li key={l.url}>
                <a href={l.url} target="_blank" rel="noopener noreferrer" className={`${linkClass} inline-flex items-center gap-1`}>
                  {l.label}
                  <ExternalLink className="size-3.5" aria-hidden="true" />
                  <span className="sr-only">(mở tab mới)</span>
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </div>

      <div className="border-t">
        <div className="mx-auto flex max-w-7xl flex-col gap-1 px-4 py-4 text-xs text-muted-foreground sm:px-6 md:flex-row md:justify-between">
          {/* 24/11 (Minh chọn, kiểu EduTalk) — thay câu "cổng độc lập"; câu dưới form đăng nhập + noindex giữ nguyên */}
          <p>
            © 2026 · Ntt.site là sản phẩm khóa luận tốt nghiệp, không phải cổng thông tin chính thức của Trường Đại học Nguyễn
            Tất Thành.
          </p>
          {/* T11.01: điều khoản · T9.03–T9.04: quyền riêng tư + mở lại lựa chọn cookie bất cứ lúc nào (rút lại dễ như đồng ý) */}
          <p className="flex flex-wrap gap-x-3 gap-y-1">
            <Link href="/dieu-khoan" className={`${linkClass} text-xs`}>
              Điều khoản
            </Link>
            <Link href="/quyen-rieng-tu" className={`${linkClass} text-xs`}>
              Quyền riêng tư &amp; cookie
            </Link>
            <CookieSettingsButton variant="inline" />
            <span>Dữ liệu công khai. Nguồn: {site.sourceName}.</span>
            {/* Gđ 16 (ADR G16-2): ghi nguồn ảnh trường — danh mục đầy đủ dựng từ PUBLIC_IMAGES ở /gioi-thieu#nguon-anh */}
            <span>
              Ảnh: Trường ĐH Nguyễn Tất Thành (ntt.edu.vn) ·{" "}
              <Link href="/gioi-thieu#nguon-anh" className={`${linkClass} text-xs underline`}>
                Nguồn ảnh
              </Link>
            </span>
          </p>
        </div>
      </div>
    </footer>
  );
}
