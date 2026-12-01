import { BookOpenCheck, GraduationCap, Wallet } from "lucide-react";
import { AreaHero } from "@/components/features/shell/area-hero";
import { formatDateVN } from "@/lib/datetime";
import { formatVnd } from "@/lib/tuition";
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
  if (tuition.ledger.balance > 0) {
    const due = tuition.semester?.tuitionDueAt ? ` · hạn ${formatDateVN(new Date(tuition.semester.tuitionDueAt))}` : "";
    return `Còn ${formatVnd(tuition.ledger.balance)}${due}${tuition.overdue ? " (đã quá hạn)" : ""}`;
  }
  if (tuition.ledger.due === 0 && tuition.ledger.paid === 0) return "Chưa phát sinh";
  return "Đã đủ";
}
