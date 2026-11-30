"use client";

import { useSyncExternalStore } from "react";
import { RouteLine } from "@/components/features/route/route-line";
import { formatDateTimeVN } from "@/lib/datetime";
import { stationStates, timelinePosition, type RouteStation } from "@/lib/route";

const subscribe = (cb: () => void) => {
  const id = setInterval(cb, 30_000);
  return () => clearInterval(id);
};

/**
 * Đợt đăng ký vẽ thành TUYẾN 3 ga: Mở → Hạn hủy → Đóng (Design v2, T5.02).
 * Vị trí "hôm nay" tính ở TRÌNH DUYỆT (dữ liệu đợt được cache ở server) — server render chưa có ga hiện tại
 * (mọi ga "sắp tới") → không lệch hydration; cập nhật mỗi 30 giây.
 */
export function PeriodTimeline({ openAt, cancelDeadline, closeAt }: { openAt: string; cancelDeadline: string | null; closeAt: string }) {
  const points = [
    { key: "open", label: "Mở đăng ký", at: openAt },
    ...(cancelDeadline ? [{ key: "cancel", label: "Hạn hủy", at: cancelDeadline }] : []),
    { key: "close", label: "Đóng đăng ký", at: closeAt },
  ];
  const passed = useSyncExternalStore(
    subscribe,
    () => timelinePosition(points.map((p) => new Date(p.at)), new Date()).passed,
    () => -2, // server: chưa biết giờ người xem
  );
  // Đã qua mốc cuối → cả tuyến "đã qua"; đang giữa 2 mốc → ga vừa qua là "đang ở đây"
  const states = passed === -2 ? stationStates(points.length, null) : stationStates(points.length, passed === points.length - 1 ? points.length : passed < 0 ? null : passed);
  const stations: RouteStation[] = points.map((p, i) => ({ key: p.key, label: p.label, detail: formatDateTimeVN(new Date(p.at)), state: states[i] }));
  return <RouteLine stations={stations} label="Các mốc của đợt đăng ký" line={2} />;
}
