import { UserRound } from "lucide-react";
import type { ReactNode } from "react";
import { PageHeader } from "@/components/features/shell/page-header";
import { ChangePasswordForm } from "./change-password-form";

/** Trang Tài khoản dùng chung SV / GV: hồ sơ (chỉ xem) + đổi mật khẩu; `children` = mục riêng của vai trò (SV: tải dữ liệu). */
export function AccountView({ profile, children }: { profile: { label: string; value: string }[]; children?: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6">
      <PageHeader icon={UserRound} title="Tài khoản" description="Thông tin hồ sơ do Phòng Đào tạo quản lý. Cần sửa thông tin, vui lòng liên hệ Phòng Đào tạo." />
      <div className="grid gap-6 lg:grid-cols-2">
        <section aria-labelledby="ho-so" className="rounded-2xl border bg-surface p-5">
          <h2 id="ho-so" className="mb-4 text-sm font-semibold">
            Hồ sơ
          </h2>
          <dl className="divide-y text-sm">
            {profile.map((row) => (
              <div key={row.label} className="grid grid-cols-[9rem_1fr] gap-3 py-2">
                <dt className="text-muted-foreground">{row.label}</dt>
                <dd className="font-medium">{row.value}</dd>
              </div>
            ))}
          </dl>
        </section>
        <section aria-labelledby="doi-mat-khau" className="rounded-2xl border bg-surface p-5">
          <h2 id="doi-mat-khau" className="mb-1 text-sm font-semibold">
            Đổi mật khẩu
          </h2>
          <p className="mb-4 text-xs text-muted-foreground">Đổi mật khẩu sẽ đăng xuất mọi thiết bị khác.</p>
          <ChangePasswordForm />
        </section>
        {children}
      </div>
    </div>
  );
}
