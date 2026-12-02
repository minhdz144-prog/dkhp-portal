import { LogIn } from "lucide-react";
import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { ThemeToggle } from "@/components/brand/theme-toggle";
import { Button } from "@/components/ui/button";
import { MobileNav } from "./mobile-nav";
import { SiteNav } from "./site-nav";

/**
 * Header khu vực công khai: logo · menu (desktop) · đổi giao diện · Đăng nhập; dưới 1280px dùng ☰.
 * T8.02 (đo ở Edge): menu 7 mục cần ~828px không xuống dòng; chỗ trống chỉ 748px ở ≥1280px nếu logo kèm dòng phụ,
 * 522–620px ở 1024–1279px (6 mục cũ cũng đã xuống dòng ở đây) → menu đầy đủ từ `xl`, và ở `xl` logo bỏ dòng phụ
 * "dành cho Trường ĐH…" (vẫn có ở chân trang, trang đăng nhập và màn hình nhỏ hơn).
 * 02/12 (Minh chụp iPhone): dưới `sm` dòng phụ bẻ 2 dòng ("…Nguyễn Tất / Thành") → 3 dòng chữ chen trong header 64px → ẩn
 * dưới `sm` (menu ☰ vẫn ghi câu này ở đầu, chân trang cũng có).
 */
export function SiteHeader() {
  return (
    // ghim khi chuyển trang (checkpoint T7.02) — xem globals.css "Ghim khung"
    <header style={{ viewTransitionName: "site-header" }} className="sticky top-0 z-40 border-b bg-background/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-2 px-4 sm:px-6">
        <MobileNav />
        <Logo withTagline className="mr-auto max-sm:**:data-[slot=logo-tagline]:hidden xl:mr-4 xl:**:data-[slot=logo-tagline]:hidden" />
        <div className="hidden flex-1 xl:block">
          <SiteNav />
        </div>
        <ThemeToggle />
        <Button className="hidden sm:inline-flex" render={<Link href="/dang-nhap" />}>
          <LogIn className="size-4" aria-hidden="true" />
          Đăng nhập
        </Button>
      </div>
    </header>
  );
}
