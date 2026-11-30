import { ArrowRight, BookOpenCheck, GraduationCap, Wallet } from "lucide-react";
import Link from "next/link";
import { AreaHero } from "@/components/features/shell/area-hero";
import { bentoCell } from "@/components/features/shell/area-overview";
import { formatDateVN } from "@/lib/datetime";
import { formatVnd } from "@/lib/tuition";
import { cn } from "@/lib/utils";
import type { TimetableData } from "@/server/services/timetable.service";
import type { CurriculumProgress } from "@/server/services/transcript.service";
import type { MyTuition } from "@/server/services/tuition.service";

const WEEKDAY = new Intl.DateTimeFormat("vi-VN", { weekday: "long", timeZone: "Asia/Ho_Chi_Minh" });

/**
 * DẢI CHÀO Tổng quan SV (v4) = `AreaHero` + 3 ô số liệu: tín chỉ tích lũy (kèm thanh tô dần) · học kỳ này · học phí.
 */
export function StudentHero({
  name,
  now,
  progress,
  timetable,
  tuition,
}: {
  name: string;
  now: Date;
  progress: CurriculumProgress | null;
  timetable: TimetableData | null;
  tuition: MyTuition | null;
}) {
  const earned = progress?.earnedCredits ?? 0;
  const total = progress?.totalCredits ?? 0;
  const pct = total > 0 ? Math.min(100, Math.round((earned / total) * 100)) : 0;
  return (
    <AreaHero
      kicker={
        <>
          Khu vực Sinh viên · <span className="capitalize">{WEEKDAY.format(now)}</span>, {formatDateVN(now)}
        </>
      }
      title={`Xin chào, ${name}`}
      intro="Lịch đăng ký của trường, lịch học hôm nay và lộ trình học tập của bạn."
      stats={[
        {
          icon: GraduationCap,
          label: "Tín chỉ tích lũy",
          value: (
            <>
              <span className="tabular-nums">{earned}</span>
              <span className="text-base font-medium text-spotlight-muted"> / {total}</span>
              <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-white/20" aria-hidden="true">
                <span className="fx-fill block h-full rounded-full bg-white" style={{ width: `${pct}%` }} />
              </span>
            </>
          ),
        },
        {
          icon: BookOpenCheck,
          label: "Học kỳ này",
          value: (
            <>
              <span className="tabular-nums">{timetable?.sections.length ?? 0}</span> lớp ·{" "}
              <span className="tabular-nums">{timetable?.totalCredits ?? 0}</span> tín chỉ
            </>
          ),
        },
        { icon: Wallet, label: "Học phí", value: tuitionHeadline(tuition) },
      ]}
    />
  );
}

/** Chưa công bố · chưa phát sinh (chưa đăng ký lớp nào) · còn nợ · đã đủ — "đã đủ" chỉ khi THẬT SỰ có khoản phải thu. */
function tuitionHeadline(tuition: MyTuition | null): string {
  if (!tuition?.published) return "Chưa công bố";
  if (tuition.ledger.balance > 0) return `Còn ${formatVnd(tuition.ledger.balance)}`;
  if (tuition.ledger.due === 0 && tuition.ledger.paid === 0) return "Chưa phát sinh";
  return "Đã đủ";
}

/** Ô HỌC PHÍ ở tổng quan (v4) — số còn nợ / đã đủ + hạn nộp; dẫn sang trang Học phí (thanh toán ở đó). */
export function TuitionCard({ tuition, now }: { tuition: MyTuition | null; now: Date }) {
  const due = tuition?.semester?.tuitionDueAt ? new Date(tuition.semester.tuitionDueAt) : null;
  const balance = tuition?.ledger.balance ?? 0;
  const owing = !!tuition?.published && balance > 0;
  return (
    <section aria-labelledby="hoc-phi-tong-quan" className={cn(bentoCell, "flex flex-col gap-3")}>
      <div className="flex items-center justify-between gap-2">
        <h2 id="hoc-phi-tong-quan" className="text-base font-semibold">
          Học phí
        </h2>
        <span className="grid size-9 place-items-center rounded-xl bg-coral-subtle text-coral-text" aria-hidden="true">
          <Wallet className="size-5" strokeWidth={1.75} />
        </span>
      </div>
      {!tuition?.published ? (
        <p className="text-sm text-muted-foreground">Học kỳ này chưa công bố học phí.</p>
      ) : tuition.ledger.due === 0 && tuition.ledger.paid === 0 ? (
        <>
          <p className="text-2xl font-bold tabular-nums">{formatVnd(0)}</p>
          <p className="text-sm text-muted-foreground">Chưa đăng ký lớp nào trong học kỳ — chưa phát sinh học phí.</p>
        </>
      ) : (
        <>
          <p className="text-2xl font-bold tabular-nums">{owing ? formatVnd(balance) : "Đã đủ"}</p>
          <p className="text-sm text-muted-foreground">
            {owing ? "Còn phải nộp" : "Không còn phải nộp"}
            {due && owing ? ` · hạn ${formatDateVN(due)}${tuition.overdue || due < now ? " (đã quá hạn)" : ""}` : ""}
          </p>
        </>
      )}
      <Link
        href="/sinh-vien/hoc-phi"
        className="mt-auto inline-flex items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline"
      >
        {owing ? "Xem & thanh toán" : "Xem học phí"} <ArrowRight className="size-4" aria-hidden="true" />
      </Link>
    </section>
  );
}
