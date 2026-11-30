import { SiteFooter } from "@/components/features/public/site-footer";
import { SiteHeader } from "@/components/features/public/site-header";

/** Khung chung các trang CÔNG KHAI (không cần đăng nhập): header · nội dung · footer. */
export default function PublicLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      {/* Bỏ qua menu — người dùng bàn phím/trình đọc màn hình đi thẳng vào nội dung */}
      <a
        href="#noi-dung"
        className="sr-only rounded-lg bg-primary px-4 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50"
      >
        Bỏ qua đến nội dung chính
      </a>
      <SiteHeader />
      {/* tabIndex -1: nhận focus bằng mã (chọn xong banner cookie — T9.03) mà không vào thứ tự Tab */}
      <main id="noi-dung" tabIndex={-1} className="flex-1 outline-none">
        {children}
      </main>
      <SiteFooter />
    </>
  );
}
