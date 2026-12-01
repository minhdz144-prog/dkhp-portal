import Link from "next/link";
import { bentoCell } from "./area-overview";
import { courseColorClass } from "@/lib/course-color";
import { PERIOD_TIMES } from "@/lib/constants";
import { nextSession, todayEmptyHint, todaySessions } from "@/lib/next-session";
import { cn } from "@/lib/utils";
import { dayLabel } from "@/server/rules";
import type { TimetableData } from "@/server/services/timetable.service";

const timeOf = (start: number, end: number) => `${PERIOD_TIMES[start - 1]?.start ?? "?"}–${PERIOD_TIMES[end - 1]?.end ?? "?"}`;

/**
 * "Hôm nay" (T5.06): các buổi học/dạy của hôm nay trong tuần học hiện tại, giờ theo bảng tiết NTTU.
 * Không có buổi nào → báo buổi gần nhất sắp tới (hết tuần thì sang tuần sau — `nextSession`). Trang gọi `connection()`
 * trước (phụ thuộc giờ request).
 * Gđ 16 (A4): chưa có lớp / ngoài học kỳ → câu gợi ý `todayEmptyHint`; SV chưa có lớp → liên kết "Đăng ký học phần" thay
 * "Xem cả tuần" (tuần trống — xem cũng không có gì).
 */
export function TodayClasses({ data, verb, href, now }: { data: TimetableData | null; verb: "học" | "dạy"; href: string; now: Date }) {
  if (!data) {
    return (
      <section aria-labelledby="hom-nay" className={`${bentoCell} space-y-2`}>
        <h2 id="hom-nay" className="text-base font-semibold">
          Hôm nay
        </h2>
        <p className="text-sm text-muted-foreground">Chưa có học kỳ hiện tại.</p>
      </section>
    );
  }
  const today = todaySessions(data.items, data.today, data.currentWeek);
  const next = nextSession(data.items, data.today, data.currentWeek);
  const hint = today.length === 0 ? todayEmptyHint(data, verb, now) : null;
  const register = hint?.kind === "no-classes" && verb === "học";
  // review Gđ 16 #3: học kỳ chưa bắt đầu / đã kết thúc → "Buổi kế tiếp" (theo lịch tuần mẫu) gây hiểu nhầm → chỉ nói ngày
  const showNext = next && (hint === null || hint.kind === "no-classes");

  return (
    <section aria-labelledby="hom-nay" className={`${bentoCell} space-y-3`}>
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="hom-nay" className="text-base font-semibold">
          Hôm nay · {dayLabel(data.today)}
        </h2>
        <span className="text-xs text-muted-foreground tabular-nums">{data.currentWeek ? `Tuần ${data.currentWeek}` : "Ngoài thời gian học kỳ"}</span>
      </div>
      {today.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Hôm nay không có buổi {verb} nào.
          {showNext && next && (
            <>
              {" "}
              Buổi kế tiếp:{" "}
              <strong className="text-foreground">
                {dayLabel(next.item.dayOfWeek)}
                {next.nextWeek && " tuần sau"}
              </strong>
              , {timeOf(next.item.startPeriod, next.item.endPeriod)} — {next.item.courseCode}.
            </>
          )}
          {hint && <span className="mt-1 block">{hint.text}</span>}
        </p>
      ) : (
        <ol className="divide-y">
          {today.map((i) => (
            <li key={i.key} className="flex gap-3 py-2.5">
              <span className="w-24 shrink-0 text-sm font-semibold tabular-nums">{timeOf(i.startPeriod, i.endPeriod)}</span>
              <span className={cn("w-1 shrink-0 rounded-full", courseColorClass(i.courseCode))} aria-hidden="true" />
              <span className="min-w-0 text-sm">
                <span className="font-medium">{i.title}</span>
                <span className="block text-xs text-muted-foreground">
                  {i.subtitle} · tiết {i.startPeriod}–{i.endPeriod}
                </span>
              </span>
            </li>
          ))}
        </ol>
      )}
      <Link href={register ? "/sinh-vien/dang-ky-hoc-phan" : href} className="inline-block text-sm font-medium text-primary underline-offset-4 hover:underline">
        {register ? "Đăng ký học phần →" : "Xem cả tuần →"}
      </Link>
    </section>
  );
}
