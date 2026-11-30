"use client";

import { useSyncExternalStore } from "react";
import { formatLongDateVN } from "@/lib/datetime";

const noop = () => () => {};

/**
 * "Thứ Ba, 10/11/2026" theo giờ Việt Nam, tính ở TRÌNH DUYỆT (trang công khai cache ở server).
 * Server render chuỗi rỗng → không lệch hydration (cùng cách với NewBadge).
 */
export function TodayLine({ className }: { className?: string }) {
  const today = useSyncExternalStore(noop, () => formatLongDateVN(new Date()), () => "");
  return (
    <span className={className} suppressHydrationWarning>
      {today}
    </span>
  );
}
