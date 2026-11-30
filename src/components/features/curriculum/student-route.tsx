import Link from "next/link";
import { bentoCell } from "@/components/features/shell/area-overview";
import { RouteLine } from "@/components/features/route/route-line";
import { termLabelOf } from "@/lib/academic";
import { planGraduation } from "@/lib/graduation-plan";
import { describeRoute, routeWindow, type RouteStation } from "@/lib/route";
import type { CurriculumProgress } from "@/server/services/transcript.service";

/**
 * "Lộ trình của bạn" (T5.06) — hình ảnh nhận diện của Ntt.site đặt ở trang tổng quan SV:
 * mỗi học kỳ trong CTĐT là 1 ga (đã qua / đang ở / sắp tới / bị chặn nếu còn môn rớt), kèm dự kiến tốt nghiệp (T5.03).
 * v3 (T7.04): ô bento lớn; từ md vẽ đủ tuyến, điện thoại chỉ CỬA SỔ 3 ga quanh học kỳ hiện tại (`routeWindow`) để
 * "Hôm nay"/việc gấp không bị đẩy xuống. Hai biến thể nằm trong CÙNG component (id `lo-trinh` chỉ 1 lần — a11y).
 */
export function StudentRoute({ progress }: { progress: CurriculumProgress | null }) {
  if (!progress) {
    return (
      <section className={bentoCell}>
        <h2 className="text-base font-semibold">Lộ trình của bạn</h2>
        <p className="text-sm text-muted-foreground">Chưa có chương trình đào tạo cho ngành và khóa của bạn.</p>
      </section>
    );
  }
  const current = progress.currentIndex;
  const plan = planGraduation({
    courses: progress.semesters.flatMap((s) => s.courses.map((c) => ({ code: c.code, credits: c.credits, prerequisites: c.prerequisites, status: c.status, suggested: s.index, type: c.type }))),
    currentIndex: current,
    maxCredits: progress.maxCredits,
    totalCredits: progress.totalCredits,
  });
  const lastIndex = Math.max(progress.semesters.length, plan.ok ? plan.graduationIndex : 0);
  const stations: RouteStation[] = Array.from({ length: lastIndex }, (_, i) => {
    const index = i + 1;
    const sem = progress.semesters.find((s) => s.index === index);
    const failed = sem?.courses.some((c) => c.status === "failed") ?? false;
    const state: RouteStation["state"] =
      current === null ? "next" : index < current ? (failed ? "blocked" : "done") : index === current ? "current" : "next";
    const isGrad = plan.ok && index === plan.graduationIndex && plan.termsLeft > 0;
    return {
      key: String(index),
      label: `HK${index}`,
      detail: isGrad ? "tốt nghiệp" : state === "blocked" ? "còn môn rớt" : sem ? `${sem.credits} TC` : "thêm",
      state,
    };
  });
  const percent = Math.round((progress.earnedCredits / progress.totalCredits) * 100);
  const currentAt = stations.findIndex((s) => s.state === "current");
  const win = routeWindow(stations, currentAt >= 0 ? currentAt : current === null ? null : stations.length);
  const label = "Các học kỳ trong chương trình đào tạo";

  return (
    <section aria-labelledby="lo-trinh" className={`${bentoCell} space-y-5`}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h2 id="lo-trinh" className="text-sm font-medium text-muted-foreground">
            Lộ trình của bạn
          </h2>
          <p className="text-xl leading-tight font-semibold tracking-tight sm:text-2xl">
            {plan.ok && plan.termsLeft > 0 ? <>Dự kiến tốt nghiệp {termLabelOf(progress.cohort, plan.graduationIndex)}</> : "Đã hoàn thành chương trình"}
          </p>
        </div>
        <p className="text-right text-sm text-muted-foreground tabular-nums">
          <span className="text-xl font-semibold text-foreground">{progress.earnedCredits}</span> / {progress.totalCredits} tín chỉ · {percent}%
        </p>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-surface-muted" aria-hidden="true">
        <div className="fx-fill h-full rounded-full bg-primary" style={{ width: `${Math.min(100, percent)}%` }} />
      </div>
      <RouteLine stations={stations} label={label} className="hidden md:block" />
      <div className="space-y-2 md:hidden">
        {win.hiddenBefore > 0 && <p className="text-xs text-muted-foreground">… {win.hiddenBefore} học kỳ trước</p>}
        <RouteLine stations={win.items} label={`${label} (quanh học kỳ hiện tại)`} description={describeRoute(stations)} />
        {win.hiddenAfter > 0 && <p className="text-xs text-muted-foreground">… còn {win.hiddenAfter} học kỳ sau</p>}
        <Link href="/sinh-vien/chuong-trinh" className="inline-block text-sm font-medium text-primary underline-offset-4 hover:underline">
          Xem cả lộ trình →
        </Link>
      </div>
      <Link href="/sinh-vien/chuong-trinh" className="hidden text-sm font-medium text-primary underline-offset-4 hover:underline md:inline-block">
        Mở bản đồ tuyến CTĐT, xem chuỗi găng và mô phỏng nếu rớt →
      </Link>
    </section>
  );
}
