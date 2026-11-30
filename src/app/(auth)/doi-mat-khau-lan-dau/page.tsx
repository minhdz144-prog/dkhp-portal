import type { Metadata } from "next";
import { Logo } from "@/components/brand/logo";
import { ThemeToggle } from "@/components/brand/theme-toggle";
import { FirstPasswordForm } from "@/components/features/auth/first-password-form";
import { PageTransition } from "@/components/features/shell/page-transition";

export const metadata: Metadata = { title: "Đổi mật khẩu lần đầu" };

/**
 * ĐỔI MẬT KHẨU LẦN ĐẦU (T11.03) — nơi duy nhất tới được khi còn cờ (ngoài đăng xuất): page và Server Action của mọi khu vực,
 * cả tệp .ics/.csv, đều chuyển về đây / từ chối; API cũng chặn nên không bỏ qua được bằng cách gọi thẳng.
 *
 * Trang TĨNH HOÀN TOÀN (không đọc phiên): bản đầu có 1 phần động trong <Suspense> → trên bản build, gửi form khi tắt JavaScript
 * xong trang TRẮNG (dev không thấy — cổng E2E trên bản build bắt được). Ai được vào: proxy.ts; đổi mật khẩu: Server Action + API.
 */
export default function FirstPasswordPage() {
  return (
    <PageTransition>
      <main id="noi-dung" tabIndex={-1} className="mx-auto flex w-full max-w-lg flex-1 flex-col px-4 py-6 outline-none sm:px-8">
        <div className="flex items-center justify-between">
          <Logo withTagline />
          <ThemeToggle />
        </div>
        <div className="flex flex-1 flex-col justify-center py-10">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Đổi mật khẩu lần đầu</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Mật khẩu được cấp chỉ dùng để vào lần đầu. Hãy đặt mật khẩu của riêng bạn để dùng tiếp — trang này chờ bạn tối đa 30 phút
            kể từ lúc đăng nhập.
          </p>
          <div className="mt-6 rounded-2xl border bg-surface p-5 shadow-xs sm:p-6">
            <FirstPasswordForm />
          </div>
        </div>
      </main>
    </PageTransition>
  );
}
