"use client";

import Link from "next/link";
import { WithPathname } from "@/components/features/common/with-pathname";
import { ROLE_HOME, ROLE_LABEL, type Role } from "@/lib/roles";
import { cn } from "@/lib/utils";
import { NAV_TRANSITION } from "./page-transition";
import { AREA_NAV, isAreaNavActive } from "./nav-config";

/** Danh sách mục menu của 1 khu vực — dùng cho sidebar desktop và Sheet trên mobile. */
function AreaNavItems({ role, onNavigate, pathname }: { role: Role; onNavigate?: () => void; pathname: string }) {
  return (
    <div className="space-y-6">
      {AREA_NAV[role].map((group, gi) => (
        <div key={group.label ?? gi}>
          {group.label && (
            <p className="mb-1.5 px-3 text-xs font-medium text-muted-foreground">{group.label}</p>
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
                    // v3 (T7.02): mục đang xem = viên thuốc nền teal nhạt (primary trên primary-subtle ≈ 4,8:1)
                    className={cn(
                      "flex h-10 items-center gap-3 rounded-lg px-3 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      active
                        ? "bg-primary-subtle font-semibold text-primary"
                        : "font-medium text-muted-foreground hover:bg-surface-muted hover:text-foreground",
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

/** Sidebar cố định bên trái (≥ lg). */
export function AppSidebar({ role, header }: { role: Role; header: React.ReactNode }) {
  return (
    <aside className="sticky top-0 hidden h-dvh w-62 shrink-0 flex-col border-r bg-surface lg:flex print:hidden">
      <div className="flex h-16 items-center px-5">{header}</div>
      <nav aria-label="Menu khu vực" className="flex-1 overflow-y-auto px-3 py-3">
        <AreaNavList role={role} />
      </nav>
      {/* Khối vai trò ở đáy — chữ tĩnh (khung tĩnh của Next, không gọi API) */}
      <div className="border-t px-5 py-4 text-xs text-muted-foreground">
        <p className="font-medium text-foreground">Khu vực {ROLE_LABEL[role]}</p>
        <p>Ntt.site · Trường ĐH Nguyễn Tất Thành</p>
      </div>
    </aside>
  );
}

export function AreaNavList(props: { role: Role; onNavigate?: () => void }) {
  return <WithPathname render={(pathname) => <AreaNavItems {...props} pathname={pathname} />} />;
}
