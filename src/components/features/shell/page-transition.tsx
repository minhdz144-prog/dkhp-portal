import { ViewTransition } from "react";

/**
 * Hiệu ứng chuyển trang (v3, T7.02) — bọc NỘI DUNG của từng `page.tsx` (không đặt ở layout: layout tồn tại suốt các lần
 * điều hướng nên enter/exit không bao giờ chạy — `node_modules/next/dist/docs/01-app/02-guides/view-transitions.md`).
 *
 * - KHÔNG `key`, KHÔNG `template.tsx`: Next 16 + cacheComponents giữ trang cũ bằng `<Activity>` → Back khôi phục state
 *   (lớp đang chọn, bộ lọc). Remount sẽ làm mất state (red team T7.02 #1, E2E "Back giữ lựa chọn").
 * - Chỉ điều hướng gắn type `nav` (`<Link transitionTypes={["nav"]}>` ở các menu) mới có hiệu ứng; mọi chuyển tiếp không
 *   type — `router.refresh()` 30 s của trang đăng ký, Back/Forward, redirect, Suspense hiện nội dung — `default: "none"`.
 * - Không hook, không "use client" → dùng thẳng trong page là Server Component. CSS: `globals.css` (vt-page-in/out).
 */
export function PageTransition({ children }: { children: React.ReactNode }) {
  return (
    <ViewTransition enter={{ nav: "vt-page-in", default: "none" }} exit={{ nav: "vt-page-out", default: "none" }} default="none">
      {children}
    </ViewTransition>
  );
}

/** Gắn vào `<Link transitionTypes={NAV_TRANSITION}>` của các MENU điều hướng → bật hiệu ứng ở `PageTransition`. */
export const NAV_TRANSITION: string[] = ["nav"];
