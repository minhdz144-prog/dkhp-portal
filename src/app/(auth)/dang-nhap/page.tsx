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
          {/* v3 (T7.05): bảng thương hiệu nền phụ, tiêu đề sans; hành trình vẫn là tuyến – ga (minh họa mang nội dung) */}
          <aside className="hidden border-r bg-surface-muted lg:flex lg:flex-col lg:justify-between lg:p-12">
            <Kicker>Cổng đào tạo &amp; đăng ký học phần</Kicker>
            <div className="space-y-10">
              <h2 className="max-w-md text-4xl leading-tight font-semibold tracking-tight text-balance">
                Từ nhập học đến tốt nghiệp — <span className="text-primary">trong một cổng</span>.
              </h2>
              <RouteLine vertical label="Hành trình của sinh viên trên Ntt.site" stations={journey} className="max-w-md" />
            </div>
            <p className="text-xs text-muted-foreground">Dành cho sinh viên &amp; giảng viên Trường ĐH Nguyễn Tất Thành</p>
          </aside>

          <main id="noi-dung" tabIndex={-1} className="flex flex-col px-4 py-6 outline-none sm:px-8">
            <div className="flex items-center justify-between">
              <Logo withTagline />
              <ThemeToggle />
            </div>
            <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-10">
              <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Đăng nhập</h1>
              <p className="mt-2 text-sm text-muted-foreground">Dùng mã sinh viên hoặc mã giảng viên được cấp.</p>
              <div className="mt-6 rounded-xl border bg-surface p-5 shadow-xs sm:p-6">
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
