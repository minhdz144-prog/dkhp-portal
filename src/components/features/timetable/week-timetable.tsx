import { courseColorClass } from "@/lib/course-color";
import { cn } from "@/lib/utils";
import { dayLabel, formatWeeks } from "@/server/rules";
import type { TimetableItem } from "@/types/timetable";

/**
 * THỜI KHÓA BIỂU TUẦN — dùng chung cho màn hình đăng ký (xem trước) và trang Thời khóa biểu (T2.04).
 * Không có hook → dùng được ở cả Server lẫn Client Component.
 *  - ≥ md: lưới thứ × tiết (CSS grid, mỗi buổi chiếm đúng số tiết)
 *  - < md: danh sách theo ngày (DESIGN.md mục 4.2)
 * Màu theo học phần (`courseColorClass`) → cùng học phần luôn cùng màu ở mọi màn hình.
 * `density="compact"` (T7.03): TỪ xl vừa cột hẹp ~24rem cạnh danh sách lớp — không min-width, ô chỉ mã HP + lớp/phòng
 * (tên học phần + "Tiết" vẫn có cho trình đọc màn hình); dưới xl (TKB trong tab, đủ rộng) hiển thị như bản đầy đủ. `highlight` = lớp VỪA đăng ký: viền xanh + nhãn "Vừa đăng ký" + hiệu ứng vào (tắt khi giảm chuyển động).
 */

export type { TimetableItem };

const SESSIONS = [
  { label: "Sáng", from: 1, to: 6 },
  { label: "Chiều", from: 7, to: 12 },
  { label: "Tối", from: 13, to: 16 },
];

export function WeekTimetable({
  items,
  emptyText = "Chưa có buổi học nào.",
  today,
  currentWeek,
  density = "full",
}: {
  items: TimetableItem[];
  emptyText?: string;
  /** thứ hôm nay (2…8) → tô đậm cột, đưa lên đầu ở mobile */
  today?: number;
  /** tuần học hiện tại → làm mờ buổi KHÔNG học tuần này */
  currentWeek?: number | null;
  /** compact: lưới gọn cho cột hẹp (xem trước khi đăng ký) */
  density?: "full" | "compact";
}) {
  const compact = density === "compact";
  const offThisWeek = (i: TimetableItem) => Boolean(currentWeek) && !i.weeks.includes(currentWeek!);
  const maxPeriod = Math.max(12, ...items.map((i) => i.endPeriod));
  const days = [2, 3, 4, 5, 6, 7, ...(items.some((i) => i.dayOfWeek === 8) ? [8] : [])];
  const sessions = SESSIONS.filter((s) => s.from <= maxPeriod);

  return (
    <div>
      {/* ---------- Lưới tuần (≥ md) ---------- */}
      <div className="hidden overflow-x-auto rounded-2xl border bg-surface shadow-xs md:block print:block print:overflow-visible print:shadow-none">
        <div
          className={cn(
            "grid min-w-[640px]",
            compact &&
              "[grid-template-columns:var(--tt-cols)] [grid-template-rows:var(--tt-rows)] xl:min-w-0 xl:[grid-template-columns:var(--tt-cols-c)] xl:[grid-template-rows:var(--tt-rows-c)]",
          )}
          style={
            compact
              ? ({
                  "--tt-cols": `3.5rem repeat(${days.length}, minmax(0, 1fr))`,
                  "--tt-rows": `2.25rem repeat(${maxPeriod}, 2.5rem)`,
                  "--tt-cols-c": `1.75rem repeat(${days.length}, minmax(0, 1fr))`,
                  "--tt-rows-c": `1.75rem repeat(${maxPeriod}, 1.75rem)`,
                } as React.CSSProperties)
              : { gridTemplateColumns: `3.5rem repeat(${days.length}, minmax(0, 1fr))`, gridTemplateRows: `2.25rem repeat(${maxPeriod}, 2.5rem)` }
          }
          role="table"
          aria-label="Thời khóa biểu tuần"
        >
          <div className="sticky left-0 border-b bg-surface" role="columnheader" />
          {days.map((d, i) => (
            <div
              key={d}
              className={cn("flex items-center justify-center gap-1 border-b border-l text-xs font-semibold", d === today && "bg-primary-subtle text-primary")}
              style={{ gridColumn: i + 2, gridRow: 1 }}
              role="columnheader"
              aria-current={d === today ? "date" : undefined}
            >
              {compact ? (
                <>
                  <span className="xl:hidden">{dayLabel(d)}</span>
                  <span className="hidden xl:inline">{d === 8 ? "CN" : `T${d}`}</span>
                </>
              ) : (
                dayLabel(d)
              )}
              {d === today && <span className={cn("font-normal", compact && "xl:hidden")}>· hôm nay</span>}
            </div>
          ))}
          {Array.from({ length: maxPeriod }, (_, p) => {
            const period = p + 1;
            const sessionStart = sessions.find((s) => s.from === period);
            return (
              <div
                key={period}
                className={cn("flex flex-col items-center justify-center border-b text-[11px] text-muted-foreground tabular-nums", sessionStart && period > 1 && "border-t-2 border-t-border")}
                style={{ gridColumn: 1, gridRow: period + 1 }}
                role="rowheader"
              >
                {sessionStart && <span className={cn("font-semibold text-foreground", compact && "xl:hidden")}>{sessionStart.label}</span>}
                <span>
                  <span className={cn(compact && "xl:sr-only")}>Tiết </span>
                  {period}
                </span>
              </div>
            );
          })}
          {/* ô nền */}
          {days.map((d, di) =>
            Array.from({ length: maxPeriod }, (_, p) => (
              <div key={`${d}-${p}`} className={cn("border-b border-l", p === 5 || p === 11 ? "border-b-2" : "", d === today && "bg-primary-subtle/40")} style={{ gridColumn: di + 2, gridRow: p + 2 }} />
            )),
          )}
          {/* buổi học */}
          {items.map((item) => {
            const col = days.indexOf(item.dayOfWeek) + 2;
            if (col < 2) return null;
            return (
              <div
                key={item.key}
                role="cell"
                data-highlight={item.highlight || undefined}
                className={cn(
                  // v4: khối bo tròn hơn + bóng mềm + viền sáng mảnh (trang trí); màu = màu học phần
                  "z-10 m-0.5 flex flex-col overflow-hidden rounded-xl leading-tight text-foreground shadow-xs ring-1 ring-foreground/5",
                  "px-2 py-1 text-xs",
                  compact && "xl:px-1.5 xl:py-0.5 xl:text-[11px]",
                  courseColorClass(item.courseCode),
                  item.tone === "planned" && "outline-2 outline-primary outline-dashed",
                  item.tone === "conflict" && cn("ml-4 opacity-95 outline-2 outline-destructive outline-dashed", compact && "xl:ml-2"),
                  item.highlight && "ring-2 ring-success animate-in fade-in zoom-in-95 duration-200",
                  offThisWeek(item) && "opacity-45",
                )}
                style={{ gridColumn: col, gridRow: `${item.startPeriod + 1} / ${item.endPeriod + 2}` }}
                title={`${item.title} — ${item.subtitle}`}
              >
                <span className="font-semibold">{item.courseCode}</span>
                <span className={cn("line-clamp-2", compact && "xl:sr-only")}>{item.title}</span>
                <span className={cn("mt-auto text-[11px] text-muted-foreground", compact && "xl:mt-0 xl:truncate xl:text-[10px]")}>{item.subtitle}</span>
                {item.highlight && <span className={cn("font-semibold text-success", compact && "xl:text-[10px]")}>Vừa đăng ký</span>}
                {item.tone === "conflict" && <span className={cn("font-semibold text-destructive", compact && "xl:text-[10px]")}>Trùng lịch</span>}
                {offThisWeek(item) && <span className="text-[11px] italic">Nghỉ tuần này</span>}
              </div>
            );
          })}
        </div>
      </div>

      {/* ---------- Danh sách theo ngày (< md) ---------- */}
      <div className="space-y-3 md:hidden print:hidden">
        {items.length === 0 && <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">{emptyText}</p>}
        {days
          .filter((d) => items.some((i) => i.dayOfWeek === d))
          .sort((a, b) => Number(b === today) - Number(a === today) || a - b)
          .map((d) => (
            <section key={d} aria-label={dayLabel(d)} className={cn("overflow-hidden rounded-2xl border bg-surface shadow-xs", d === today && "border-primary")}>
              <h3 className={cn("border-b px-4 py-2 text-sm font-semibold", d === today && "bg-primary-subtle text-primary")}>
                {dayLabel(d)}
                {d === today && <span className="ml-2 rounded-full bg-primary px-2 py-0.5 text-xs font-medium text-primary-foreground">Hôm nay</span>}
              </h3>
              <ul className="divide-y">
                {items
                  .filter((i) => i.dayOfWeek === d)
                  .sort((a, b) => a.startPeriod - b.startPeriod)
                  .map((i) => (
                    <li key={i.key} className={cn("flex gap-3 px-4 py-3", offThisWeek(i) && "opacity-50")}>
                      <span className={cn("w-1.5 shrink-0 rounded-full", courseColorClass(i.courseCode), i.tone === "conflict" && "bg-destructive")} aria-hidden="true" />
                      <span className="w-16 shrink-0 text-xs text-muted-foreground tabular-nums">
                        Tiết {i.startPeriod}–{i.endPeriod}
                      </span>
                      <span className="min-w-0 flex-1 text-sm">
                        <span className="block font-medium">
                          {i.courseCode} · {i.title}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          {i.subtitle} · tuần {formatWeeks(i.weeks)}
                        </span>
                        {i.highlight && <span className="block text-xs font-semibold text-success">Vừa đăng ký</span>}
                        {i.tone === "planned" && <span className="text-xs font-medium text-primary">Đang chọn</span>}
                        {i.tone === "conflict" && <span className="text-xs font-medium text-destructive">Đang chọn · trùng lịch</span>}
                        {offThisWeek(i) && <span className="text-xs italic">Nghỉ tuần này</span>}
                      </span>
                    </li>
                  ))}
              </ul>
            </section>
          ))}
      </div>
    </div>
  );
}
