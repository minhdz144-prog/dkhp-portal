import { ROLE_LABEL, type Role } from "@/lib/roles";
import { cn } from "@/lib/utils";

/** Lớp chung của 1 ô bento (v3): mặt trắng viền mảnh, không lồng thẻ trong thẻ. */
export const bentoCell = "rounded-xl border bg-surface p-5 shadow-xs";

/**
 * Trang tổng quan khu vực — v3 "App hiện đại" (T7.04): lời chào gọn → lưới bento có thứ bậc.
 *
 * MỘT thứ tự DOM = thứ tự trên điện thoại (việc gấp lên đầu): `alert` → `aside` → `main`.
 * Desktop (lg): `main` (lộ trình) là ô LỚN chiếm 2 cột bên trái, `alert` + `aside` xếp ở cột phải — đặt bằng
 * `col-start`/`row-start`, không nhân đôi khối nào (id trong khối không bị trùng — a11y).
 * Các khối con tự là ô bento (`bentoCell`). "Lối tắt" trùng menu nên v3 bỏ hẳn (Minh chọn 13/11).
 * Đánh đổi có chủ đích: desktop thứ tự Tab (cột phải trước) khác thứ tự nhìn (ô lớn bên trái) — ưu tiên việc gấp (WCAG 2.4.3).
 * (Không dùng lời chào theo giờ: phần phụ thuộc giờ nằm ở khối con, trang gọi `connection()`.)
 */
export function AreaOverview({
  name,
  role,
  intro,
  alert,
  main,
  aside,
  children,
}: {
  name: string;
  role: Role;
  intro: string;
  /** việc gấp theo lịch học vụ (ví dụ đợt đăng ký đang mở) — luôn ở ĐẦU trên điện thoại, cột phải trên desktop */
  alert?: React.ReactNode;
  /** ô lớn (desktop: 2 cột trái) */
  main?: React.ReactNode;
  /** các ô nhỏ (desktop: cột phải, dưới `alert`) */
  aside?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6">
      <header className="space-y-1">
        <p className="text-sm text-muted-foreground">Khu vực {ROLE_LABEL[role]}</p>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Xin chào, {name}</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">{intro}</p>
      </header>

      {(alert || main || aside) && (
        <div className="grid gap-4 lg:grid-cols-3 lg:items-start">
          {alert && <div className="min-w-0 space-y-4 empty:hidden lg:col-start-3 lg:row-start-1">{alert}</div>}
          {aside && <div className="min-w-0 space-y-4 lg:col-start-3">{aside}</div>}
          {main && (
            // chỉ có ô lớn (tổng quan GV) → trải hết 3 cột
            <div className={cn("min-w-0 space-y-4 lg:col-start-1 lg:row-start-1", alert || aside ? "lg:col-span-2 lg:row-span-2" : "lg:col-span-3")}>{main}</div>
          )}
        </div>
      )}

      {children}
    </div>
  );
}
