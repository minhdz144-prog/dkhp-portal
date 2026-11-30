"use client";

import Link from "next/link";
import { useEffect } from "react";
import { WithPathname } from "@/components/features/common/with-pathname";
import { ROLE_HOME } from "@/lib/roles";
import { cn } from "@/lib/utils";
import { NAV_TRANSITION } from "./page-transition";
import { AREA_NAV, isAreaNavActive } from "./nav-config";

/** Thanh điều hướng dưới cùng cho SINH VIÊN trên điện thoại (≤ 768px) — mobile-first (DESIGN.md mục 3). */
function BottomNavItems({ pathname }: { pathname: string }) {
  const items = AREA_NAV.student.flatMap((g) => g.items).filter((i) => i.mobile);
  return (
    <nav
      aria-label="Điều hướng nhanh"
      style={{ viewTransitionName: "bottom-nav" }} // ghim khi chuyển trang (checkpoint T7.02)
      className="fixed inset-x-0 bottom-0 z-40 border-t bg-surface/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden print:hidden"
    >
      <ul className="grid grid-cols-5">
        {items.map(({ href, mobile, icon: Icon }) => {
          const active = isAreaNavActive(pathname, href, ROLE_HOME.student);
          return (
            <li key={href}>
              <Link
                href={href}
                transitionTypes={NAV_TRANSITION}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex h-16 flex-col items-center justify-center gap-1 px-1 text-[11px] leading-tight font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                  active ? "font-semibold text-primary" : "text-muted-foreground",
                )}
              >
                <span className={cn("flex h-8 w-14 items-center justify-center rounded-full transition-colors", active && "bg-primary-subtle")}>
                  <Icon className="size-5" strokeWidth={1.75} aria-hidden="true" />
                </span>
                <span className="line-clamp-1 text-center">{mobile}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/**
 * T9.03 (red team #7): đẩy banner cookie lên TRÊN menu dưới bằng biến CSS `--consent-offset` trên `<body>`. Đặt trong
 * effect + dọn ở cleanup → chạy cả khi Next ẩn cây SV trong `<Activity>` (chuyển sang trang công khai: offset về 0).
 * (Không dùng `body:has(...)` — khớp cả cây đang ẩn.) Từ `md` banner đặt đáy riêng, menu dưới cũng ẩn.
 */
export function BottomNav() {
  useEffect(() => {
    document.body.style.setProperty("--consent-offset", "calc(4rem + env(safe-area-inset-bottom))");
    return () => {
      document.body.style.removeProperty("--consent-offset");
    };
  }, []);
  return <WithPathname render={(pathname) => <BottomNavItems pathname={pathname} />} />;
}
