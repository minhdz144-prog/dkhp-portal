import type { Metadata, Viewport } from "next";
import { Be_Vietnam_Pro } from "next/font/google";
import { Providers } from "@/components/providers";
import { THEME_COLOR } from "@/lib/brand";
import { themeBootScript } from "@/lib/theme/theme-core";
import "./globals.css";

// Font DUY NHẤT của hệ thống (v3: một họ sans, cả tiêu đề) — đủ dấu tiếng Việt (docs/DESIGN.md mục 2).
// next/font tự lưu font về máy khi build → không gọi Google lúc chạy (CSP font-src 'self').
const beVietnamPro = Be_Vietnam_Pro({
  variable: "--font-be-vietnam",
  subsets: ["vietnamese", "latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "Ntt.site — Cổng đào tạo & đăng ký học phần",
    template: "%s · Ntt.site",
  },
  description:
    "Ntt.site — cổng thông tin đào tạo và đăng ký học phần trực tuyến dành cho sinh viên, giảng viên Trường ĐH Nguyễn Tất Thành. Cổng độc lập, không phải trang chính thức của trường.",
  // Cổng độc lập — không để công cụ tìm kiếm lập chỉ mục, tránh nhầm với trang chính thức của trường (T7.07 giữ nguyên)
  robots: {
    index: false,
    follow: false,
    googleBot: { index: false, follow: false },
  },
};

// T11.01: màu thanh tiêu đề khi cài như ứng dụng — 1 giá trị cố định (không theo prefers-color-scheme, xem src/lib/brand.ts)
export const viewport: Viewport = { themeColor: THEME_COLOR };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // suppressHydrationWarning: script đầu trang gắn class "light"/"dark" + color-scheme lên <html> trước khi React hydrate
    <html
      lang="vi"
      className={`${beVietnamPro.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        {/* T9.02: chạy TRƯỚC khi vẽ → không nhấp nháy; chỉ đọc `ntt.theme` khi được phép ghi nhớ tùy chọn (chuỗi hằng — trang vẫn tĩnh) */}
        <script dangerouslySetInnerHTML={{ __html: themeBootScript() }} />
      </head>
      <body className="min-h-full flex flex-col">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
