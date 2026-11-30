/**
 * Số hiển thị khi "đếm lên" tại tiến độ `progress` ∈ [0, 1] (T8.03): easeOutCubic — nhanh lúc đầu, chậm dần về đích —
 * làm tròn số nguyên. Tiến độ ngoài khoảng bị kẹp; giá trị lạ (NaN) → đích (không bao giờ kẹt ở 0).
 */
export function countUpValue(progress: number, target: number): number {
  const p = Number.isFinite(progress) ? Math.min(Math.max(progress, 0), 1) : 1;
  return Math.round(target * (1 - (1 - p) ** 3));
}
