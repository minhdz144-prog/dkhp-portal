"use client";

import { useSyncExternalStore } from "react";

const NEW_DAYS = 7;
const noop = () => () => {};

/**
 * Badge "Mới" (≤ 7 ngày). Tính ở TRÌNH DUYỆT theo giờ hiện tại của người xem: danh sách tin được cache
 * ở server (`'use cache'`) nên không thể tính "mới" lúc render server. Server render rỗng → không lệch hydration.
 */
export function NewBadge({ publishedAt }: { publishedAt: string }) {
  const isNew = useSyncExternalStore(
    noop,
    () => Date.now() - new Date(publishedAt).getTime() <= NEW_DAYS * 24 * 3600_000,
    () => false,
  );
  if (!isNew) return null;
  return <span className="rounded-sm bg-coral px-1.5 py-0.5 text-[11px] font-semibold text-coral-foreground">Mới</span>;
}
