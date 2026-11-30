"use client";

import { CalendarCheck2, CalendarClock, CalendarX2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { formatDateTimeVN } from "@/lib/datetime";
import { cn } from "@/lib/utils";
import type { BoardPeriodState } from "@/server/services/registration-board.service";

/** Thời gian còn lại "2 ngày 03:15:09". */
export function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(total / 86400);
  const hh = String(Math.floor((total % 86400) / 3600)).padStart(2, "0");
  const mm = String(Math.floor((total % 3600) / 60)).padStart(2, "0");
  const ss = String(total % 60).padStart(2, "0");
  return `${d > 0 ? `${d} ngày ` : ""}${hh}:${mm}:${ss}`;
}

/**
 * Đồng hồ đếm ngược theo GIỜ SERVER: bù lệch giữa đồng hồ máy SV và server (`serverNow`),
 * tránh SV chỉnh giờ máy để "mở sớm" giao diện (server vẫn chặn — luật 1).
 * Hết giờ → tự tải lại dữ liệu (router.refresh) để chuyển trạng thái.
 */
export function useCountdown(target: string, serverNow: string) {
  const router = useRouter();
  const [offset] = useState(() => new Date(serverNow).getTime() - Date.now());
  const [remaining, setRemaining] = useState(() => new Date(target).getTime() - new Date(serverNow).getTime());
  useEffect(() => {
    const id = setInterval(() => {
      const left = new Date(target).getTime() - (Date.now() + offset);
      setRemaining(left);
      if (left <= 0) {
        clearInterval(id);
        router.refresh();
      }
    }, 1000);
    return () => clearInterval(id);
  }, [target, offset, router]);
  return remaining;
}

export function PeriodBanner({ state, serverNow }: { state: BoardPeriodState; serverNow: string }) {
  if (state.kind === "upcoming") return <UpcomingBanner state={state} serverNow={serverNow} />;
  if (state.kind === "open") return <OpenBanner state={state} serverNow={serverNow} />;
  return (
    <div role="status" className="flex gap-3 rounded-2xl border bg-surface-muted p-4">
      <CalendarX2 className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
      <div className="text-sm">
        <p className="font-semibold">Không trong thời gian đăng ký</p>
        <p className="text-muted-foreground">{state.message} Bạn vẫn xem được danh sách lớp và xếp thử thời khóa biểu.</p>
      </div>
    </div>
  );
}

function UpcomingBanner({ state, serverNow }: { state: Extract<BoardPeriodState, { kind: "upcoming" }>; serverNow: string }) {
  const remaining = useCountdown(state.period.openAt, serverNow);
  return (
    <div role="status" className="flex flex-wrap items-center gap-4 rounded-2xl border border-info/30 bg-info-subtle p-4 shadow-xs">
      <CalendarClock className="size-6 shrink-0 text-info" aria-hidden="true" />
      <div className="min-w-0 flex-1 basis-60 text-sm">
        <p className="font-semibold">{state.period.name} chưa mở</p>
        <p className="text-muted-foreground">Mở lúc {formatDateTimeVN(new Date(state.period.openAt))}. Bạn có thể chọn trước lớp và xem thời khóa biểu.</p>
      </div>
      <p className="text-2xl font-semibold text-info tabular-nums" aria-live="off">
        {formatRemaining(remaining)}
      </p>
    </div>
  );
}

function OpenBanner({ state, serverNow }: { state: Extract<BoardPeriodState, { kind: "open" }>; serverNow: string }) {
  const remaining = useCountdown(state.period.closeAt, serverNow);
  const urgent = remaining < 24 * 3600_000;
  return (
    <div role="status" className={cn("flex flex-wrap items-center gap-4 rounded-2xl border p-4 shadow-xs", urgent ? "border-warning/40 bg-warning-subtle" : "border-success/30 bg-success-subtle")}>
      <CalendarCheck2 className={cn("size-6 shrink-0", urgent ? "text-warning" : "text-success")} aria-hidden="true" />
      <div className="min-w-0 flex-1 basis-60 text-sm">
        <p className="font-semibold">{state.period.name} đang mở</p>
        <p className="text-muted-foreground">
          Đóng lúc {formatDateTimeVN(new Date(state.period.closeAt))} · hạn hủy {formatDateTimeVN(new Date(state.period.cancelDeadline))}
        </p>
      </div>
      <p className="text-xs text-muted-foreground sm:text-right">
        Còn lại
        <span className={cn("block text-lg font-semibold tabular-nums", urgent ? "text-warning" : "text-success")}>{formatRemaining(remaining)}</span>
      </p>
    </div>
  );
}
