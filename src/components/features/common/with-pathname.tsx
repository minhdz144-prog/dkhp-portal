"use client";

import { usePathname } from "next/navigation";
import { Suspense } from "react";

function PathnameReader({ render }: { render: (pathname: string) => React.ReactNode }) {
  return <>{render(usePathname())}</>;
}

/**
 * Đọc pathname (để tô mục menu đang chọn) mà KHÔNG làm hỏng khung tĩnh của Next 16:
 * ở route động (/lop-hoc-phan/[id], /thong-bao/bai/[slug]) pathname là dữ liệu theo URL → phải trong <Suspense>.
 * Fallback = cùng menu nhưng chưa tô mục nào → khung vẫn hiện ngay khi chuyển trang.
 */
export function WithPathname({ render }: { render: (pathname: string) => React.ReactNode }) {
  return (
    <Suspense fallback={render("")}>
      <PathnameReader render={render} />
    </Suspense>
  );
}
