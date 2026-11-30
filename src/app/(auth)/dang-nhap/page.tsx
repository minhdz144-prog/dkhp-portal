import type { Metadata } from "next";
import Link from "next/link";
import { Kicker } from "@/components/brand/editorial";
import { Logo } from "@/components/brand/logo";
import { ThemeToggle } from "@/components/brand/theme-toggle";
import { LoginForm } from "@/components/features/auth/login-form";
import { RouteLine } from "@/components/features/route/route-line";
import { PageTransition } from "@/components/features/shell/page-transition";
import { passwordResetEnabled } from "@/lib/features";

export const metadata: Metadata = { title: "Đăng nhập" };

/** Hành trình của sinh viên trên Ntt.site — mỗi ga là một nhóm tính năng (minh họa có nội dung, Design v2). */
const journey = [
  { key: "nhap-hoc", label: "Nhập học", detail: "Chương trình đào tạo vẽ thành bản đồ học phần", state: "done" as const },
  { key: "dang-ky", label: "Đăng ký học phần", detail: "Cảnh báo trùng lịch, tiên quyết, tín chỉ ngay khi chọn lớp", state: "current" as const },
  { key: "hoc", label: "Học & thi", detail: "Thời khóa biểu, tải lịch vào điện thoại, thông báo cá nhân", state: "next" as const },
  { key: "ket-qua", label: "Kết quả", detail: "Điểm, GPA hệ 4 / hệ 10, tiến độ tích lũy", state: "next" as const },
  { key: "tot-nghiep", label: "Tốt nghiệp", detail: "Dự kiến học kỳ tốt nghiệp từ chính bảng điểm của bạn", state: "next" as const },
];

/**
 * Trang đăng nhập 3 vai trò. Không dùng logo trường. T7.07: bỏ dải demo, cảnh báo vàng và hộp tài khoản demo (web dùng như
 * sản phẩm thật) — dưới nút Đăng nhập vẫn nhắc dùng tài khoản Ntt.site, không dùng mật khẩu cổng của trường (`LoginForm`).
 * Đã đăng nhập mà mở trang này → proxy.ts chuyển về khu vực của mình.
 */
export default function LoginPage() {
  return (
    <PageTransition>
      <>
        <div className="grid flex-1 lg:grid-cols-2">
          {/* Cột thương hiệu — chỉ hiện trên màn hình lớn */}
          {/* v4 (Gđ 15): dải gradient TỐI như dải chào (lớp .inverse: chữ phụ sáng, màu tuyến bản tối, vòng focus trắng);
              quầng sáng trang trí aria-hidden, chạy 1 nhịp rồi dừng. Hành trình vẫn là tuyến – ga (minh họa mang nội dung). */}
          <aside className="inverse relative isolate hidden overflow-hidden bg-gradient-to-br from-spotlight to-spotlight-2 text-spotlight-foreground lg:flex lg:flex-col lg:justify-between lg:p-12 print:hidden">
            <div aria-hidden="true" className="fx-float pointer-events-none absolute -top-32 -right-24 -z-10 size-96 rounded-full bg-spotlight-glow/25 blur-3xl" />
            <div aria-hidden="true" className="fx-float-slow pointer-events-none absolute -bottom-32 -left-24 -z-10 size-80 rounded-full bg-spotlight-glow/15 blur-3xl" />
            <Kicker className="text-spotlight-muted">Cổng đào tạo &amp; đăng ký học phần</Kicker>
            <div className="space-y-10">
              <h2 className="max-w-md text-4xl leading-tight font-bold tracking-tight text-balance">
                Từ nhập học đến tốt nghiệp — <span className="text-sidebar-primary">trong một cổng</span>.
              </h2>
              <RouteLine vertical label="Hành trình của sinh viên trên Ntt.site" stations={journey} className="max-w-md" />
            </div>
            <p className="text-xs text-spotlight-muted">Dành cho sinh viên &amp; giảng viên Trường ĐH Nguyễn Tất Thành</p>
          </aside>

          <main id="noi-dung" tabIndex={-1} className="flex flex-col px-4 py-6 outline-none sm:px-8">
            <div className="flex items-center justify-between">
              <Logo withTagline />
              <ThemeToggle />
            </div>
            <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-10">
              <h1 className="text-3xl font-bold tracking-tight">Đăng nhập</h1>
              <p className="mt-2 text-sm text-muted-foreground">Dùng mã sinh viên hoặc mã giảng viên được cấp.</p>
              <div className="mt-6 rounded-3xl border bg-surface p-5 shadow-md sm:p-7">
                {/* Form trong KHUNG TĨNH (không Suspense) → đăng nhập được cả khi trình duyệt tắt JavaScript */}
                <LoginForm passwordReset={passwordResetEnabled()} />
              </div>
              <p className="mt-8 text-center text-sm text-muted-foreground">
                <Link href="/" className="rounded-sm text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  ← Về trang chủ
                </Link>
              </p>
            </div>
          </main>
        </div>
      </>
    </PageTransition>
  );
}
