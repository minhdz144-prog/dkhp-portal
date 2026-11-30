"use client";

import { useSyncExternalStore } from "react";
import { cn } from "@/lib/utils";

const subscribe = (cb: () => void) => {
  const id = setInterval(cb, 30_000);
  return () => clearInterval(id);
};

/**
 * Trạng thái đợt đăng ký trên trang chủ (dữ liệu đợt được cache ở server, chỉ có ngày giờ) —
 * tính ở trình duyệt theo giờ hiện tại, cập nhật mỗi 30 giây. Server render "—" → không lệch hydration.
 */
export function PeriodStatus({ openAt, closeAt }: { openAt: string; closeAt: string }) {
  const status = useSyncExternalStore(
    subscribe,
    () => {
      const now = Date.now();
      if (now < new Date(openAt).getTime()) return "upcoming";
      if (now < new Date(closeAt).getTime()) return "open";
      return "closed";
    },
    () => "unknown",
  );
  const map = {
    upcoming: { label: "Sắp mở", className: "bg-info-subtle text-info" },
    open: { label: "Đang mở", className: "bg-success-subtle text-success" },
    closed: { label: "Đã đóng", className: "bg-surface-muted text-muted-foreground" },
    unknown: { label: "—", className: "bg-surface-muted text-muted-foreground" },
  } as const;
  const s = map[status as keyof typeof map];
  return <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", s.className)}>{s.label}</span>;
}
