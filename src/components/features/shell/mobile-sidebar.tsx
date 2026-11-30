"use client";

import { Menu } from "lucide-react";
import { useState } from "react";
import { LogoMark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { ROLE_LABEL, type Role } from "@/lib/roles";
import { AreaNavList } from "./app-sidebar";

/** Menu khu vực trên màn hình < lg: nút ☰ mở Sheet; chọn mục thì tự đóng. */
export function MobileSidebar({ role }: { role: Role }) {
  const [open, setOpen] = useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger render={<Button variant="ghost" size="icon" className="lg:hidden" aria-label="Mở menu" />}>
        <Menu className="size-5" aria-hidden="true" />
      </SheetTrigger>
      <SheetContent side="left" className="w-72 gap-0 p-0">
        <SheetHeader className="flex-row items-center gap-2.5 border-b px-4 py-3">
          <LogoMark />
          <div>
            <SheetTitle>Ntt.site</SheetTitle>
            <SheetDescription className="text-xs">Khu vực {ROLE_LABEL[role]}</SheetDescription>
          </div>
        </SheetHeader>
        <nav aria-label="Menu khu vực (di động)" className="flex-1 overflow-y-auto px-3 py-4">
          <AreaNavList role={role} onNavigate={() => setOpen(false)} />
        </nav>
      </SheetContent>
    </Sheet>
  );
}
