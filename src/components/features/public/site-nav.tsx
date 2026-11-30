"use client";

import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { WithPathname } from "@/components/features/common/with-pathname";
import { NAV_TRANSITION } from "@/components/features/shell/page-transition";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { isNavActive, PUBLIC_NAV } from "@/lib/public-nav";

// v3 (T7.02): menu dạng viên thuốc; v4 (Gđ 15): mục đang xem nền teal nhạt + chữ teal (primary trên primary-subtle ≥ 4.5:1)
const linkClass =
  "inline-flex h-9 items-center gap-1 rounded-full px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-surface-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 aria-[current=page]:bg-primary-subtle aria-[current=page]:font-semibold aria-[current=page]:text-primary data-[active=true]:bg-primary-subtle data-[active=true]:text-primary";

/** Menu desktop (≥ xl — T8.02: 7 mục không vừa ở lg). Client Component chỉ vì cần `usePathname` để đánh dấu mục đang xem. */
function SiteNavItems({ pathname }: { pathname: string }) {
  return (
    <nav aria-label="Điều hướng chính" className="hidden xl:block">
      <ul className="flex items-center gap-0.5">
        {PUBLIC_NAV.map((item) => {
          const active = isNavActive(pathname, item.href);
          if (!item.children) {
            return (
              <li key={item.href}>
                <Link href={item.href} transitionTypes={NAV_TRANSITION} className={linkClass} aria-current={active ? "page" : undefined}>
                  {item.label}
                </Link>
              </li>
            );
          }
          return (
            <li key={item.href}>
              <DropdownMenu>
                <DropdownMenuTrigger className={linkClass} data-active={active}>
                  {item.label}
                  <ChevronDown className="size-4" aria-hidden="true" />
                </DropdownMenuTrigger>
                <DropdownMenuContent className="w-56" align="start">
                  {item.children.map((child) => (
                    <DropdownMenuItem
                      key={child.href}
                      className="h-9 px-2.5 text-sm"
                      render={<Link href={child.href} transitionTypes={NAV_TRANSITION} aria-current={pathname === child.href ? "page" : undefined} />}
                    >
                      {child.label}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function SiteNav() {
  return <WithPathname render={(pathname) => <SiteNavItems pathname={pathname} />} />;
}
