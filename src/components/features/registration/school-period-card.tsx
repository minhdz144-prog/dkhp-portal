import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { PeriodStatus } from "@/components/features/news/period-status";
import { PeriodTimeline } from "@/components/features/news/period-timeline";
import { bentoCell } from "@/components/features/shell/area-overview";
import { Button } from "@/components/ui/button";
import { currentRegistrationPeriods } from "@/server/services/public.service";

/**
 * "Lịch đăng ký của trường" (T7.04) — việc GẤP theo lịch học vụ đặt ĐẦU trang tổng quan SV.
 *
 * Chỉ biết ngày giờ + khóa áp dụng của đợt (dữ liệu công khai, đã cache); đợt còn lọc theo ngành/tình trạng ở backend
 * nên ô này KHÔNG khẳng định "bạn được đăng ký" — nút phụ dẫn sang trang đăng ký (nơi kiểm tra chính xác).
 * Lọc theo khóa của SV khi đợt có giới hạn khóa; bỏ đợt đã đóng. Không còn đợt nào → không hiện gì.
 * Trang gọi `connection()` trước (so với giờ hiện tại); trạng thái "đang mở/sắp mở" tính ở trình duyệt.
 */
export async function SchoolPeriodCard({ cohort, now }: { cohort: number | null; now: Date }) {
  const { periods } = await currentRegistrationPeriods();
  const relevant = periods.filter(
    (p) => new Date(p.closeAt).getTime() > now.getTime() && (p.cohorts.length === 0 || cohort === null || p.cohorts.includes(cohort)),
  );
  if (relevant.length === 0) return null;

  return (
    <section aria-labelledby="lich-dang-ky" className={bentoCell}>
      <h2 id="lich-dang-ky" className="text-base font-semibold">
        Lịch đăng ký của trường
      </h2>
      <ul className="mt-3 space-y-4">
        {relevant.map((p) => (
          <li key={p.id} className="space-y-2">
            <p className="flex items-start justify-between gap-2 text-sm font-medium">
              <span>
                {p.name}
                <span className="block text-xs font-normal text-muted-foreground">{p.cohorts.length ? `Khóa ${p.cohorts.join(", ")}` : "Mọi khóa"}</span>
              </span>
              <span className="shrink-0 whitespace-nowrap">
                <PeriodStatus openAt={p.openAt} closeAt={p.closeAt} />
              </span>
            </p>
            <PeriodTimeline openAt={p.openAt} cancelDeadline={p.cancelDeadline} closeAt={p.closeAt} />
          </li>
        ))}
      </ul>
      <Button variant="secondary" className="mt-4 w-full" render={<Link href="/sinh-vien/dang-ky-hoc-phan" />}>
        Mở trang đăng ký
        <ArrowRight className="size-4" aria-hidden="true" />
      </Button>
    </section>
  );
}
