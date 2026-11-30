"use client";

import { LogIn, Menu } from "lucide-react";
import Link from "next/link";
import { WithPathname } from "@/components/features/common/with-pathname";
import { NAV_TRANSITION } from "@/components/features/shell/page-transition";
import { useState } from "react";
import { LogoMark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { isNavActive, PUBLIC_NAV } from "@/lib/public-nav";
import { cn } from "@/lib/utils";

/** Menu mobile (< xl): nút ☰ mở Sheet bên trái; bấm một liên kết thì tự đóng. */
function MobileNavInner({ pathname }: { pathname: string }) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);

  const itemClass = (active: boolean) =>
    cn(
      "flex h-11 items-center rounded-lg px-3 text-sm font-medium transition-colors hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
      active ? "bg-primary-subtle text-primary" : "text-foreground",
    );

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger render={<Button variant="ghost" size="icon" className="xl:hidden" aria-label="Mở menu" />}>
        <Menu className="size-5" aria-hidden="true" />
      </SheetTrigger>
      <SheetContent side="left" className="w-80 gap-0 overflow-y-auto p-0">
        <SheetHeader className="flex-row items-center gap-2.5 border-b px-4 py-3">
          <LogoMark />
          <div>
            <SheetTitle>Ntt.site</SheetTitle>
            <SheetDescription className="text-xs">dành cho Trường ĐH Nguyễn Tất Thành</SheetDescription>
          </div>
        </SheetHeader>
        <nav aria-label="Điều hướng chính (di động)" className="flex-1 px-3 py-3">
          <ul className="space-y-0.5">
            {PUBLIC_NAV.map((item) => (
              <li key={item.href}>
                {item.children ? (
                  <>
                    <p className="px-3 pt-3 pb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                      {item.label}
                    </p>
                    <ul className="space-y-0.5">
                      {item.children.map((child) => (
                        <li key={child.href}>
                          <Link
                            href={child.href}
                            transitionTypes={NAV_TRANSITION}
                            onClick={close}
                            className={itemClass(pathname === child.href)}
                            aria-current={pathname === child.href ? "page" : undefined}
                          >
                            {child.label}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <Link
                    href={item.href}
                    transitionTypes={NAV_TRANSITION}
                    onClick={close}
                    className={itemClass(isNavActive(pathname, item.href))}
                    aria-current={isNavActive(pathname, item.href) ? "page" : undefined}
                  >
                    {item.label}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </nav>
        <div className="border-t p-4">
          <Button className="w-full" render={<Link href="/dang-nhap" onClick={close} />}>
            <LogIn className="size-4" aria-hidden="true" />
            Đăng nhập
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}

export function MobileNav() {
  return <WithPathname render={(pathname) => <MobileNavInner pathname={pathname} />} />;
}
