"use client";

import { ChevronRight } from "lucide-react";
import { WithPathname } from "@/components/features/common/with-pathname";
import { ROLE_LABEL, type Role } from "@/lib/roles";
import { findNavItem } from "./nav-config";

/**
 * Vị trí hiện tại trên header khu vực (v3, T7.02): "Sinh viên › Đăng ký học phần".
 * Header là KHUNG TĨNH (hiện ngay khi chuyển trang) → đọc pathname trong <Suspense> riêng (`WithPathname`);
 * lúc chưa có pathname chỉ hiện tên khu vực.
 */
export function HeaderTitle({ role }: { role: Role }) {
  return (
    <WithPathname
      render={(pathname) => {
        const item = findNavItem(role, pathname);
        return (
          <p className="flex min-w-0 items-center gap-1.5 text-sm">
            <span className="shrink-0 text-muted-foreground">{item ? ROLE_LABEL[role] : `Khu vực ${ROLE_LABEL[role]}`}</span>
            {item && (
              <>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="truncate font-medium text-foreground">{item.label}</span>
              </>
            )}
          </p>
        );
      }}
    />
  );
}
