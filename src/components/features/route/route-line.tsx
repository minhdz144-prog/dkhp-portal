import { cn } from "@/lib/utils";
import { describeRoute, STATION_STATE_LABEL, type RouteStation, type StationState } from "@/lib/route";

/**
 * Tuyến – ga (Design v2 "Báo + tuyến", T5.01): hình ảnh nhận diện của Ntt.site.
 * Vẽ bằng danh sách có thứ tự (<ol>) + CSS — trình đọc màn hình đọc được từng ga, không cần SVG.
 * Điện thoại: tuyến DỌC; từ md: tuyến NGANG. Đoạn đã đi: nét liền màu tuyến; đoạn sắp tới: nét đứt.
 * Server Component (không state) — dùng được ở mọi nơi.
 */
export function RouteLine({
  stations,
  label,
  className,
  line = 1,
  vertical = false,
  description,
}: {
  stations: RouteStation[];
  /** Tên tuyến cho trình đọc màn hình, ví dụ "Lộ trình 8 học kỳ" */
  label: string;
  className?: string;
  /** Màu tuyến `--line-1..4` */
  line?: 1 | 2 | 3 | 4;
  /** Luôn vẽ dọc (mặc định: dọc trên điện thoại, ngang từ md) */
  vertical?: boolean;
  /** câu mô tả cho trình đọc màn hình (mặc định tự tính từ `stations`) — cửa sổ vài ga truyền mô tả của CẢ tuyến (T7.04) */
  description?: string;
}) {
  // md: chỉ áp khi KHÔNG ép dọc
  const h = (cls: string) => (vertical ? "" : cls);
  return (
    <div className={className}>
      <p className="sr-only">{description ?? describeRoute(stations)}</p>
      <ol aria-label={label} className={cn("grid", h("md:grid-flow-col md:auto-cols-fr"))}>
        {stations.map((s, i) => {
          const nextState = stations[i + 1]?.state;
          const travelled = s.state === "done" && (nextState === "done" || nextState === "current");
          return (
            <li
              key={s.key}
              aria-current={s.state === "current" ? "step" : undefined}
              className={cn("relative flex gap-3 pb-6 last:pb-0", h("md:flex-col md:items-center md:gap-2 md:pb-0 md:text-center"))}
            >
              {nextState && (
                <span
                  aria-hidden="true"
                  className={cn(
                    "absolute top-4 bottom-0 left-[7px] border-l-2",
                    h("md:top-[7px] md:right-[-50%] md:bottom-auto md:left-1/2 md:border-t-2 md:border-l-0"),
                    travelled ? cn("border-solid", LINE_BORDER[line]) : "border-dashed",
                  )}
                />
              )}
              <StationDot state={s.state} line={line} />
              <div className={cn("min-w-0", h("md:px-1"))}>
                <p className={cn("text-sm leading-tight", s.state === "current" ? "font-semibold" : "font-medium", s.state === "next" && "text-muted-foreground")}>
                  {s.label}
                  <span className="sr-only"> — {STATION_STATE_LABEL[s.state]}</span>
                </p>
                {s.detail && <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">{s.detail}</p>}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

const LINE_BORDER = { 1: "border-line-1", 2: "border-line-2", 3: "border-line-3", 4: "border-line-4" } as const;
const LINE_BG = { 1: "bg-line-1", 2: "bg-line-2", 3: "bg-line-3", 4: "bg-line-4" } as const;
const LINE_TEXT = { 1: "text-line-1", 2: "text-line-2", 3: "text-line-3", 4: "text-line-4" } as const;

/** Ga: ● đã qua · ◉ đang ở · ○ sắp tới · ⊘ bị chặn. Ô 16px để đường nối (2px) đi qua tâm. */
export function StationDot({ state, line = 1, className }: { state: StationState; line?: 1 | 2 | 3 | 4; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative z-10 mt-0 flex size-4 shrink-0 items-center justify-center rounded-full",
        state === "done" && LINE_BG[line],
        state === "current" && cn("border-[3px] bg-background ring-4 ring-background", LINE_BORDER[line]),
        state === "next" && "border-2 bg-background",
        state === "blocked" && "border-2 border-destructive bg-background",
        className,
      )}
    >
      {/* v4: vòng sóng lan ra quanh ga đang ở (trang trí — giảm chuyển động thì đứng yên) */}
      {state === "current" && <span className={cn("fx-ping -z-10", LINE_TEXT[line])} />}
      {state === "current" && <span className={cn("size-1.5 rounded-full", LINE_BG[line])} />}
      {state === "blocked" && <span className="h-0.5 w-2 rotate-45 rounded bg-destructive" />}
    </span>
  );
}
