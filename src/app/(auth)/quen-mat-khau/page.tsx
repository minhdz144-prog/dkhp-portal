import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Logo } from "@/components/brand/logo";
import { ThemeToggle } from "@/components/brand/theme-toggle";
import { ForgotPasswordForm } from "@/components/features/auth/forgot-password-form";
import { PageTransition } from "@/components/features/shell/page-transition";
import { passwordResetEnabled } from "@/lib/features";

export const metadata: Metadata = { title: "Quên mật khẩu" };

/** QUÊN MẬT KHẨU (T11.04) — trang TĨNH (công tắc đọc lúc build); tắt tính năng → 404. Khung + form không phụ thuộc phiên. */
export default function ForgotPasswordPage() {
  if (!passwordResetEnabled()) notFound();
  return (
    <PageTransition>
      <main id="noi-dung" tabIndex={-1} className="mx-auto flex w-full max-w-lg flex-1 flex-col px-4 py-6 outline-none sm:px-8">
        <div className="flex items-center justify-between">
          <Logo withTagline />
          <ThemeToggle />
        </div>
        <div className="flex flex-1 flex-col justify-center py-10">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Quên mật khẩu</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Nhận mã 8 số qua email trường cấp rồi tự đặt mật khẩu mới. Mật khẩu hiện tại vẫn dùng được cho tới khi bạn nhập đúng mã.
          </p>
          <div className="mt-6 rounded-2xl border bg-surface p-5 shadow-xs sm:p-6">
            <ForgotPasswordForm />
          </div>
          <p className="mt-6 text-center text-xs text-balance text-muted-foreground">
            Chỉ đặt lại mật khẩu Ntt.site — cổng độc lập, không phải trang chính thức của Trường ĐH Nguyễn Tất Thành.
          </p>
          <p className="mt-4 text-center text-sm text-muted-foreground">
            <Link href="/dang-nhap" className="rounded-sm text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
              ← Về đăng nhập
            </Link>
          </p>
        </div>
      </main>
    </PageTransition>
  );
}
