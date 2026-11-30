import { cn } from "@/lib/utils";

/** Thanh sĩ số: xanh (< 80%) → cam (≥ 80%) → đỏ (đầy). Dùng ở quản trị và màn hình đăng ký. */
export function SeatMeter({ enrolled, capacity, className }: { enrolled: number; capacity: number; className?: string }) {
  const ratio = capacity > 0 ? Math.min(1, enrolled / capacity) : 1;
  const tone = ratio >= 1 ? "bg-destructive" : ratio >= 0.8 ? "bg-warning" : "bg-success";
  return (
    <div className={cn("grid gap-1", className)}>
      <span className="text-sm tabular-nums">
        <span className="font-medium">{enrolled}</span>
        <span className="text-muted-foreground">/{capacity}</span>
      </span>
      <span
        className="h-1.5 w-full overflow-hidden rounded-full bg-surface-muted"
        role="meter"
        aria-valuemin={0}
        aria-valuemax={capacity}
        aria-valuenow={enrolled}
        aria-label={`Sĩ số ${enrolled} trên ${capacity}`}
      >
        <span className={cn("block h-full rounded-full", tone)} style={{ width: `${ratio * 100}%` }} />
      </span>
    </div>
  );
}
