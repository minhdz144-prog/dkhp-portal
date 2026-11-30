import { PageSkeleton } from "@/components/features/shell/app-shell";

/**
 * Suspense ngầm của route: page gọi `await requirePageUser()` ở dòng đầu (bắt buộc — CLAUDE.md mục 5),
 * nên khi chuyển trang trong cùng khu vực, ranh giới này cho khung hiện NGAY thay vì chặn điều hướng
 * (Next 16 instant navigation — node_modules/next/dist/docs/01-app/02-guides/instant-navigation.md).
 */
export default function Loading() {
  return <PageSkeleton />;
}
