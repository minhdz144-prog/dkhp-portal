"use client";

import Link from "next/link";
import { WithPathname } from "@/components/features/common/with-pathname";
import { ROLE_HOME, ROLE_LABEL, type Role } from "@/lib/roles";
import { cn } from "@/lib/utils";
import { NAV_TRANSITION } from "./page-transition";
import { AREA_NAV, isAreaNavActive } from "./nav-config";

/**
 * Danh sách mục menu của 1 khu vực — sidebar máy tính VÀ Sheet điện thoại (Gđ 15: cả 2 cùng nền TỐI, lớp `.inverse`).
 * Mục đang xem = nền accent + chữ teal sáng + vạch nhấn bên trái; vòng focus `sidebar-ring`. Mọi cặp chữ/nền + vòng focus đo
 * ở `design-tokens.test.ts` (và E2E "v4 chung" đo màu thật trên trình duyệt).
 */
function AreaNavItems({ role, onNavigate, pathname }: { role: Role; onNavigate?: () => void; pathname: string }) {
  return (
    <div className="space-y-6">
      {AREA_NAV[role].map((group, gi) => (
        <div key={group.label ?? gi}>
          {group.label && (
            <p className="mb-1.5 px-3 text-xs font-medium tracking-wide text-sidebar-muted uppercase">
              {group.label}
            </p>
          )}
          <ul className="space-y-0.5">
            {group.items.map(({ href, label, icon: Icon }) => {
              const active = isAreaNavActive(pathname, href, ROLE_HOME[role]);
              return (
                <li key={href}>
                  <Link
                    href={href}
                    transitionTypes={NAV_TRANSITION}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "relative flex h-10 items-center gap-3 rounded-xl px-3 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
                      active
                        ? "bg-sidebar-accent font-semibold text-sidebar-accent-foreground shadow-[0_0_28px_-10px_var(--sidebar-primary)] before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-full before:bg-sidebar-primary"
                        : "font-medium text-sidebar-muted hover:bg-white/[0.06] hover:text-sidebar-foreground",
                    )}
                  >
                    <Icon className="size-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    {label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

/**
 * Sidebar bên trái (≥ lg) — v4: nền tối xanh mực ở cả 2 chế độ (lớp `.inverse`: vòng focus/chữ phụ của con cháu đọc được). `<aside>` kéo dài HẾT chiều cao trang (nền tối không
 * bị cụt khi trang dài hơn màn hình / ảnh chụp toàn trang); phần nội dung bên trong mới dính (`sticky`) theo màn hình.
 */
export function AppSidebar({ role, header }: { role: Role; header: React.ReactNode }) {
  return (
    <aside className="inverse hidden w-64 shrink-0 bg-sidebar text-sidebar-foreground lg:block print:hidden">
      <div className="sticky top-0 flex h-dvh flex-col">
        <div className="flex h-16 items-center px-5">{header}</div>
        <nav aria-label="Menu khu vực" className="flex-1 overflow-y-auto px-3 py-3">
          <AreaNavList role={role} />
        </nav>
        {/* Khối vai trò ở đáy — chữ tĩnh (khung tĩnh của Next, không gọi API) */}
        <div className="m-3 rounded-xl bg-white/[0.05] px-4 py-3 text-xs ring-1 ring-white/[0.06]">
          <p className="font-semibold text-sidebar-foreground">Khu vực {ROLE_LABEL[role]}</p>
          <p className="mt-0.5 text-sidebar-muted">Ntt.site · ĐH Nguyễn Tất Thành</p>
        </div>
      </div>
    </aside>
  );
}

export function AreaNavList(props: { role: Role; onNavigate?: () => void }) {
  return <WithPathname render={(pathname) => <AreaNavItems {...props} pathname={pathname} />} />;
}
