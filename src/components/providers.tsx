"use client";

import { CookieConsent } from "@/components/features/consent/cookie-consent";
import { ThemeProvider } from "@/components/theme/theme-provider";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";

/**
 * Provider dùng chung toàn ứng dụng (đặt trong root layout):
 * - ThemeProvider: chế độ sáng/tối theo hệ điều hành; nhớ lựa chọn (`ntt.theme`) CHỈ khi người dùng cho phép
 *   "Ghi nhớ tùy chọn" (T9.02 — bộ tự viết thay next-themes; script đầu trang ở `app/layout.tsx`)
 * - TooltipProvider: bắt buộc cho component Tooltip
 * - Toaster: thông báo nổi (toast) — gọi `toast.success(...)` từ "sonner"
 * - CookieConsent: banner xin phép cookie lần đầu + hộp "Cài đặt cookie" (T9.03) — NGOÀI mọi `<main>`
 */
export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider>
      <TooltipProvider>
        {children}
        <CookieConsent />
        <Toaster position="top-center" richColors closeButton />
      </TooltipProvider>
    </ThemeProvider>
  );
}
