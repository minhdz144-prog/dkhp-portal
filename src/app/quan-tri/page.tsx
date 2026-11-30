import { AlertTriangle, Armchair, ArrowRight, CalendarRange, ClipboardList, GraduationCap, Hourglass, LayoutDashboard, type LucideIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { SeatMeter } from "@/components/features/admin/class-section/seat-meter";
import { EmptyState } from "@/components/features/common/empty-state";
import { AreaHero } from "@/components/features/shell/area-hero";
import { bentoCell } from "@/components/features/shell/area-overview";
import { PageHeader } from "@/components/features/shell/page-header";
import { PageTransition } from "@/components/features/shell/page-transition";
import { Button } from "@/components/ui/button";
import { requirePageUser } from "@/lib/auth-guard";
import { ACTOR_LABEL, AUDIT_LABEL } from "@/lib/audit-labels";
import { formatDateTimeVN } from "@/lib/datetime";
import { cn } from "@/lib/utils";
import { listPreferencePeriods, type PreferencePeriodRow } from "@/server/services/allocation.service";
import { getDashboard, type ClassAlert } from "@/server/services/dashboard.service";

export const metadata: Metadata = { title: "Bảng điều khiển" };

const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);

type Severity = "high" | "medium" | "low";
const SEVERITY_DOT: Record<Severity, string> = { high: "bg-destructive", medium: "bg-warning", low: "bg-info" };
const SEVERITY_LABEL: Record<Severity, string> = { high: "Gấp", medium: "Nên xem", low: "Theo dõi" };

/** Màu cột biểu đồ theo khóa — màu tuyến (đồ họa ≥ 3:1 trên nền, design-tokens.test); số liệu vẫn ghi bằng CHỮ bên phải. */
const COHORT_BAR = ["bg-line-1", "bg-line-4", "bg-line-3", "bg-line-2"] as const;

/**
 * BẢNG ĐIỀU KHIỂN PHÒNG ĐÀO TẠO (T3.04; v3 T7.05: bento KPI + "cần chú ý" có mức độ; v4 Gđ 15: dải chào `AreaHero`
 * KHÔNG số liệu — chỉ dòng học kỳ + lời chào; KPI có chip biểu tượng; biểu đồ khóa màu tuyến).
 * Số liệu chính là Ô SỐ (không vẽ biểu đồ cho 1 con số); "đăng ký theo khóa" là 1 chuỗi → cột ngang 1 màu
 * có nhãn số + bảng; trạng thái đầy/dưới ngưỡng luôn kèm CHỮ (mức độ, sĩ số), không chỉ màu.
 * Không có nút chính: trang theo dõi, hành động nằm ở menu/liên kết từng mục.
 */
export default async function AdminHome() {
  const user = await requirePageUser("admin"); // BẮT BUỘC dòng đầu (CLAUDE.md mục 5)
  const [d, periods] = await Promise.all([
    getDashboard(),
    // Gđ 12: API riêng (KHÔNG thêm trường vào get_dashboard — có golden); lỗi → bỏ qua mục nguyện vọng, không hỏng bảng
    listPreferencePeriods().catch((): PreferencePeriodRow[] => []),
  ]);

  if (!d.semester) {
    return (
      <PageTransition>
        <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6">
          <PageHeader icon={LayoutDashboard} title={`Xin chào, ${user.name}`} />
          <EmptyState
            icon={CalendarRange}
            title="Chưa có học kỳ hiện tại"
            description="Thiết lập học kỳ hiện tại để bắt đầu theo dõi đăng ký. (Thiết lập học kỳ, mở lớp học phần và đợt đăng ký.)"
            action={<Button render={<Link href="/quan-tri/hoc-ky" />}>Đến trang Học kỳ</Button>}
          />
        </div>
      </PageTransition>
    );
  }
  const s = d.stats;
  const maxCohort = Math.max(1, ...d.byCohort.map((b) => b.enrollments));
  const fill = pct(s.seatsUsed, s.seatsTotal);

  const notYet = Math.max(0, s.activeStudents - s.registeredStudents);
  // Gđ 12: đợt nguyện vọng cần PĐT làm bước tiếp (đang giữ chỗ = gấp nhất — sinh viên ngoài không đăng ký được lớp đó)
  const preference = periods.flatMap((p) => {
    const href = `/quan-tri/dot-nguyen-vong/${p.id}`;
    const run = p.run;
    if (!run) {
      return p.status === "closed" && p.wishCount > 0
        ? [{ n: p.wishCount, text: `nguyện vọng ở “${p.name}” đã đóng — chưa chốt danh sách`, severity: "high" as const, href }]
        : [];
    }
    if (run.status === "frozen") return [{ n: run.participants, text: `SV ở “${p.name}” đã chốt — chưa phân bổ`, severity: "high" as const, href }];
    if (run.status === "computed" || run.status === "applying")
      return [{ n: run.progress.total - run.progress.applied, text: `SV ở “${p.name}” chưa ghi kết quả (lớp đang được giữ chỗ)`, severity: "high" as const, href }];
    return [];
  });
  // Gđ 13: lớp đã hủy mà chưa dọn xong (SV còn kẹt ở lớp, luật 5 chặn lớp thay thế; còn lớp dở thì không mở được đợt)
  const pendingCancels = d.pendingCancellations ?? [];
  const attention = [
    pendingCancels.length > 0 && {
      n: pendingCancels.length,
      text: `lớp đang hủy dở (${pendingCancels.map((c) => c.code).join(", ")}) — bấm “Tiếp tục hủy”`,
      severity: "high",
      href: "/quan-tri/lop-hoc-phan?loc=da-huy",
    },
    ...preference,
    s.fullClasses > 0 && { n: s.fullClasses, text: "lớp đã đầy", severity: "high", href: "/quan-tri/lop-hoc-phan" },
    s.waiting > 0 && { n: s.waiting, text: "SV đang trong danh sách chờ — cân nhắc tăng sĩ số / mở thêm lớp", severity: "high", href: "/quan-tri/lop-hoc-phan" },
    s.belowThresholdClasses > 0 && { n: s.belowThresholdClasses, text: "lớp dưới sĩ số tối thiểu để mở", severity: "medium", href: "/quan-tri/lop-hoc-phan?loc=duoi-toi-thieu" },
    s.belowMinCreditStudents > 0 && { n: s.belowMinCreditStudents, text: `SV đăng ký dưới ${d.semester.minCredits} tín chỉ`, severity: "medium" },
    notYet > 0 && { n: notYet, text: "SV đang học chưa đăng ký lớp nào", severity: "low" },
  ].filter(Boolean) as { n: number; text: string; severity: Severity; href?: string }[];

  return (
    <PageTransition>
      <div className="stagger mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6">
        {/* v4: dải chào KHÔNG có ô số liệu (KPI nằm ngay dưới — không lặp nhãn: ui-v3.spec khoanh nhãn trong <dl>, strict mode).
            Câu "Thiết lập học kỳ, mở lớp học phần…" là dấu hiệu nhận dạng NỘI DUNG trang của db:check-guard — đừng xóa;
            "Xin chào" là chữ auth.setup chờ sau khi đăng nhập (mọi vai trò). */}
        <AreaHero
          kicker={<>Bảng điều khiển · Phòng Đào tạo · {d.semester.name}</>}
          title={`Xin chào, ${user.name}`}
          intro="Thiết lập học kỳ, mở lớp học phần và đợt đăng ký; theo dõi đăng ký học phần của học kỳ hiện tại."
        />

        {/* Hàng KPI — 4 ô bento */}
        <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Kpi icon={ClipboardList} tone="bg-primary-subtle text-primary" label="Lượt đăng ký" value={s.enrollments.toLocaleString("vi-VN")} hint={`${s.registeredStudents}/${s.activeStudents} SV đã đăng ký (${pct(s.registeredStudents, s.activeStudents)}%)`} />
          <Kpi icon={Armchair} tone="bg-info-subtle text-info" label="Lấp đầy chỗ" value={`${fill}%`} hint={`${s.seatsUsed.toLocaleString("vi-VN")}/${s.seatsTotal.toLocaleString("vi-VN")} chỗ · ${s.openClasses} lớp mở`} progress={fill} />
          <Kpi icon={GraduationCap} tone="bg-success-subtle text-success" label="TB tín chỉ / SV" value={s.avgCredits.toLocaleString("vi-VN")} hint={`Giới hạn ${d.semester.minCredits}–${d.semester.maxCredits} TC`} />
          <Kpi icon={Hourglass} tone="bg-coral-subtle text-coral-text" label="Danh sách chờ" value={String(s.waiting)} hint="SV chờ lớp đã đầy" />
        </dl>

        {attention.length > 0 && (
          <section aria-labelledby="chu-y" className={cn(bentoCell, "border-l-4 border-l-warning bg-gradient-to-r from-warning-subtle to-surface to-60%")}>
            <h2 id="chu-y" className="mb-3 flex items-center gap-2 text-base font-semibold">
              <span className="grid size-8 place-items-center rounded-xl bg-warning-subtle text-warning" aria-hidden="true">
                <AlertTriangle className="size-4" />
              </span>
              Cần chú ý
            </h2>
            <ul className="grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
              {attention.map((a) => (
                <li key={a.text} className="flex items-baseline gap-2">
                  {/* mức độ = chấm màu + CHỮ hiển thị (không truyền thông tin chỉ bằng màu — WCAG 1.4.1) */}
                  <span className="inline-flex w-[4.5rem] shrink-0 items-center gap-1.5 text-xs font-medium text-muted-foreground">
                    <span className={cn("size-2 shrink-0 rounded-full", SEVERITY_DOT[a.severity])} aria-hidden="true" />
                    {SEVERITY_LABEL[a.severity]}
                  </span>
                  {a.href ? (
                    <Link href={a.href} className="underline-offset-4 hover:underline">
                      <strong className="font-semibold tabular-nums">{a.n}</strong> {a.text}
                    </Link>
                  ) : (
                    <span>
                      <strong className="font-semibold tabular-nums">{a.n}</strong> {a.text}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="grid gap-4 lg:grid-cols-2">
          <section aria-labelledby="theo-khoa" className={cn(bentoCell, "space-y-3")}>
            <div>
              <h2 id="theo-khoa" className="text-base font-semibold">
                Lượt đăng ký theo khóa
              </h2>
              <p className="text-xs text-muted-foreground">Số lượt đăng ký lớp · số sinh viên đã đăng ký</p>
            </div>
            {d.byCohort.length === 0 ? (
              <p className="text-sm text-muted-foreground">Chưa có lượt đăng ký.</p>
            ) : (
              <table className="w-full text-sm">
                <caption className="sr-only">Lượt đăng ký theo khóa tuyển sinh</caption>
                <thead className="sr-only">
                  <tr>
                    <th>Khóa</th>
                    <th>Lượt đăng ký</th>
                    <th>Sinh viên</th>
                  </tr>
                </thead>
                <tbody>
                  {d.byCohort.map((b, i) => (
                    <tr key={b.cohort} className="grid grid-cols-[5.5rem_1fr_auto] items-center gap-3 py-1.5" title={`Khóa ${b.cohort}: ${b.enrollments} lượt, ${b.students} sinh viên`}>
                      <th scope="row" className="text-left font-medium whitespace-nowrap tabular-nums">
                        Khóa {b.cohort}
                      </th>
                      <td>
                        <span className={cn("block h-4 rounded-full", COHORT_BAR[i % COHORT_BAR.length])} style={{ width: `${(b.enrollments / maxCohort) * 100}%` }} aria-hidden="true" />
                      </td>
                      <td className="text-right whitespace-nowrap tabular-nums">
                        <span className="font-semibold">{b.enrollments}</span> <span className="text-muted-foreground">· {b.students} SV</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <section aria-labelledby="gan-day" className={cn(bentoCell, "space-y-3")}>
            <div className="flex items-center justify-between">
              <h2 id="gan-day" className="text-base font-semibold">
                Hoạt động gần đây
              </h2>
              <Link href="/quan-tri/nhat-ky" className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                Nhật ký <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            </div>
            {d.recent.length === 0 ? (
              <p className="text-sm text-muted-foreground">Chưa có hoạt động nào trong học kỳ này.</p>
            ) : (
              <ul className="divide-y text-sm">
                {d.recent.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-baseline gap-x-2 py-2">
                    <span className="font-medium">{AUDIT_LABEL[r.action] ?? r.action}</span>
                    {r.classCode && <span className="font-mono text-xs">{r.classCode}</span>}
                    <span className="text-xs text-muted-foreground">· {ACTOR_LABEL[r.actorRole] ?? r.actorRole}</span>
                    <time className="ml-auto text-xs text-muted-foreground tabular-nums" dateTime={r.at}>
                      {formatDateTimeVN(new Date(r.at))}
                    </time>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <AlertList title="Lớp đầy / sắp đầy" items={d.fullest} empty="Chưa có lớp nào gần đầy." />
          <AlertList
            title="Lớp dưới ngưỡng mở lớp"
            items={d.belowThreshold}
            empty="Mọi lớp đều đạt sĩ số tối thiểu."
            showMin
            more={s.belowThresholdClasses > 0 ? { href: "/quan-tri/lop-hoc-phan?loc=duoi-toi-thieu", label: "Xem và hủy lớp" } : undefined}
          />
        </div>
      </div>
    </PageTransition>
  );
}

/** Ô KPI: nhãn nhỏ + chip biểu tượng (trang trí, aria-hidden) · số lớn · ghi chú (· thanh tiến độ nếu là tỉ lệ). */
function Kpi({ icon: Icon, tone, label, value, hint, progress }: { icon: LucideIcon; tone: string; label: string; value: string; hint?: string; progress?: number }) {
  return (
    <div className={cn(bentoCell, "space-y-1 p-4 sm:p-5")}>
      <dt className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
        <span>{label}</span>
        <span className={cn("grid size-9 shrink-0 place-items-center rounded-xl", tone)}>
          <Icon className="size-[18px]" strokeWidth={1.75} aria-hidden="true" />
        </span>
      </dt>
      <dd className="text-3xl leading-tight font-semibold tabular-nums">{value}</dd>
      {progress !== undefined && (
        <dd aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-surface-muted">
          <span className="block h-full rounded-full bg-primary" style={{ width: `${Math.min(100, progress)}%` }} />
        </dd>
      )}
      {hint && <dd className="text-xs text-muted-foreground">{hint}</dd>}
    </div>
  );
}

function AlertList({
  title,
  items,
  empty,
  showMin,
  more,
}: {
  title: string;
  items: ClassAlert[];
  empty: string;
  showMin?: boolean;
  /** liên kết hành động (Gđ 13: "Xem và hủy lớp →" — liên kết, KHÔNG phải nút chính) */
  more?: { href: string; label: string };
}) {
  return (
    <section className={cn(bentoCell, "space-y-3")} aria-label={title}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-base font-semibold">{title}</h2>
        {more && (
          <Link href={more.href} className="inline-flex items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline">
            {more.label} <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
        )}
      </div>
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className="divide-y">
          {items.map((c) => (
            <li key={c.id} className="grid grid-cols-[1fr_7rem] items-center gap-3 py-2 text-sm">
              <span className="min-w-0">
                <span className="font-mono font-medium">{c.code}</span>
                <span className="block truncate text-xs text-muted-foreground">{c.courseName}</span>
                {showMin && <span className="text-xs text-warning">Cần tối thiểu {c.minToOpen}</span>}
              </span>
              <SeatMeter enrolled={c.enrolled} capacity={c.capacity} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
