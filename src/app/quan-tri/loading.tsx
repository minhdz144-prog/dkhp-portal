import { OverviewSkeleton } from "@/components/features/shell/area-hero";

/** Khung tải trang TỔNG QUAN (v4): có sẵn hình dải chào tối — không chớp sáng → tối khi nội dung tới. */
export default function Loading() {
  return <OverviewSkeleton stats={0} />;
}
