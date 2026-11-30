/**
 * Hình ảnh "tuyến – ga" của Ntt.site (Design v2, T5.01): hàm thuần dựng dữ liệu cho `RouteLine`.
 * Không phụ thuộc React → unit test được, dùng chung server/client.
 */

export type StationState = "done" | "current" | "next" | "blocked";

export type RouteStation = {
  key: string;
  label: string;
  detail?: string;
  state: StationState;
};

export const STATION_STATE_LABEL: Record<StationState, string> = {
  done: "đã qua",
  current: "đang ở đây",
  next: "sắp tới",
  blocked: "bị chặn",
};

/**
 * Trạng thái từng ga theo vị trí hiện tại.
 * - `currentIndex = null`: chưa lên tuyến (mọi ga "sắp tới").
 * - `currentIndex ≥ count`: đã đi hết tuyến (mọi ga "đã qua").
 * - `blocked`: ga bị chặn (ví dụ học kỳ có môn rớt) — ưu tiên hơn "sắp tới", không đè "đã qua"/"hiện tại".
 */
export function stationStates(count: number, currentIndex: number | null, blocked: readonly number[] = []): StationState[] {
  const blockedSet = new Set(blocked);
  return Array.from({ length: Math.max(0, count) }, (_, i) => {
    if (currentIndex !== null && i < currentIndex) return "done";
    if (currentIndex !== null && i === currentIndex) return "current";
    return blockedSet.has(i) ? "blocked" : "next";
  });
}

/** Câu mô tả cho trình đọc màn hình: "Đã qua 5/8 ga. Đang ở: Học kỳ 6. Ga tiếp theo: Học kỳ 7." */
export function describeRoute(stations: readonly RouteStation[]): string {
  const done = stations.filter((s) => s.state === "done").length;
  const current = stations.find((s) => s.state === "current");
  const next = stations.find((s) => s.state === "next" || s.state === "blocked");
  const parts = [`Đã qua ${done}/${stations.length} ga.`];
  if (current) parts.push(`Đang ở: ${current.label}.`);
  if (next) parts.push(`Ga tiếp theo: ${next.label}.`);
  return parts.join(" ");
}

/**
 * Vị trí "hôm nay" trên một dòng thời gian các mốc tăng dần (mở đợt → hạn hủy → đóng đợt).
 * Trả về chỉ số mốc cuối cùng ĐÃ qua (-1 nếu chưa tới mốc đầu) và tỉ lệ 0..1 trên đoạn kế tiếp.
 */
export function timelinePosition(points: readonly Date[], now: Date): { passed: number; fraction: number } {
  const t = now.getTime();
  let passed = -1;
  for (let i = 0; i < points.length; i++) if (t >= points[i].getTime()) passed = i;
  if (passed === -1 || passed === points.length - 1) return { passed, fraction: 0 };
  const a = points[passed].getTime();
  const b = points[passed + 1].getTime();
  return { passed, fraction: b > a ? Math.min(1, Math.max(0, (t - a) / (b - a))) : 0 };
}

/**
 * Cửa sổ `size` ga quanh ga hiện tại (T7.04) — điện thoại chỉ hiện vài ga thay vì cả tuyến (việc gấp lên đầu màn hình).
 * Ga hiện tại nằm giữa khi có thể; `currentIndex = null` (chưa lên tuyến) → các ga đầu; `≥ số ga` (đã đi hết) → các ga cuối.
 */
export function routeWindow<T>(stations: readonly T[], currentIndex: number | null, size = 3): { items: T[]; start: number; hiddenBefore: number; hiddenAfter: number } {
  const n = stations.length;
  const width = Math.min(size, n);
  const center = currentIndex === null ? 0 : Math.min(currentIndex, n - 1);
  const start = Math.max(0, Math.min(center - Math.floor(width / 2), n - width));
  const items = stations.slice(start, start + width);
  return { items, start, hiddenBefore: start, hiddenAfter: n - start - items.length };
}
