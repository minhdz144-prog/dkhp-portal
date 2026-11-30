import { CalendarDays } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/features/common/empty-state";
import { Button } from "@/components/ui/button";
import { formatDateVN } from "@/lib/datetime";
import type { TimetableData } from "@/server/services/timetable.service";
import { TimetableActions } from "./timetable-actions";
import { WeekTimetable } from "./week-timetable";

/** Nội dung trang Thời khóa biểu / Lịch dạy (dùng chung SV và GV). */
export function TimetableView({ data, emptyTitle, emptyDescription, emptyAction, icsHref }: { data: TimetableData; emptyTitle: string; emptyDescription: string; emptyAction?: { href: string; label: string }; /** route tải .ics (T4.05) */ icsHref?: string }) {
  if (data.items.length === 0) {
    return (
      <EmptyState
        icon={CalendarDays}
        title={emptyTitle}
        description={emptyDescription}
        action={emptyAction ? <Button render={<Link href={emptyAction.href} />}>{emptyAction.label}</Button> : undefined}
      />
    );
  }
  return (
    <div className="space-y-5">
      {icsHref && <TimetableActions icsHref={icsHref} icsFileLabel={`lịch học kỳ ${data.semester.code}`} />}
      <dl className="grid gap-3 sm:grid-cols-3">
        <Stat label="Học kỳ" value={data.semester.code} hint={`${formatDateVN(new Date(data.semester.startDate))} – ${formatDateVN(new Date(data.semester.endDate))}`} />
        <Stat label="Tuần học hiện tại" value={data.currentWeek ? `Tuần ${data.currentWeek}` : "—"} hint={data.currentWeek ? "Buổi mờ: không học tuần này" : "Ngoài thời gian học kỳ"} />
        <Stat label="Số lớp · tín chỉ" value={`${data.sections.length} lớp · ${data.totalCredits} TC`} />
      </dl>
      <div data-guide="tkb.lich">
        <WeekTimetable items={data.items} today={data.today} currentWeek={data.currentWeek} />
      </div>
      <section aria-labelledby="ds-lop" className="rounded-2xl border bg-surface">
        <h2 id="ds-lop" className="border-b px-4 py-3 text-sm font-semibold">
          Danh sách lớp
        </h2>
        <ul className="divide-y">
          {data.sections.map((s) => (
            <li key={s.code} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-3 text-sm">
              <span className="font-mono font-semibold">{s.code}</span>
              <span className="min-w-0 flex-1 basis-40">{s.courseName}</span>
              <span className="text-muted-foreground tabular-nums">{s.credits} TC · {s.extra}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-2xl border bg-surface p-4">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-lg font-semibold tabular-nums">{value}</dd>
      {hint && <dd className="text-xs text-muted-foreground">{hint}</dd>}
    </div>
  );
}
