import { ArrowLeft, ListOrdered, TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { DemandTable, ResultsTable, RunOverview, RunStats, RUN_STATUS_LABEL } from "@/components/features/admin/allocation/allocation-blocks";
import { AuditCheck, DryRunPanel, FreezePanel, RunPanel } from "@/components/features/admin/allocation/allocation-controls";
import { PageHeader } from "@/components/features/shell/page-header";
import { PageTransition } from "@/components/features/shell/page-transition";
import { Button } from "@/components/ui/button";
import { requirePageUser } from "@/lib/auth-guard";
import { formatDateTimeVN } from "@/lib/datetime";
import { getPreferencePeriodDetail } from "@/server/services/allocation.service";
import { allocationResultsQuerySchema } from "@/validations/preference-period";

export const metadata: Metadata = { title: "Chi tiết đợt nguyện vọng" };

const at = (iso: string) => formatDateTimeVN(new Date(iso));

/**
 * CHI TIẾT ĐỢT NGUYỆN VỌNG (Gđ 12) — đi đúng các bước của máy trạng thái: Nhu cầu · Chạy thử · Chốt danh sách · (chờ vòng số
 * công cộng) · Phân bổ chính thức · Ghi kết quả (tiến độ, tạm dừng/tiếp tục, 1 người ghi) · Dừng ghi và trả chỗ · Kết quả + CSV +
 * Kiểm toán (2 khối cuối CHỈ khi đã xong/dừng — trước đó không có dữ liệu từng sinh viên).
 */
export default async function PreferencePeriodDetailPage({ params, searchParams }: PageProps<"/quan-tri/dot-nguyen-vong/[id]">) {
  await requirePageUser("admin"); // BẮT BUỘC dòng đầu (CLAUDE.md mục 5)
  const { id } = await params;
  await connection(); // trạng thái + đếm ngược phụ thuộc giờ hiện tại
  const d = await getPreferencePeriodDetail(id);
  if (!d) notFound();
  const query = allocationResultsQuerySchema.parse(await searchParams);
  const serverNow = new Date().toISOString();
  const run = d.run;
  const done = run !== null && (run.status === "applied" || run.status === "stopped");
  const status = run
    ? (RUN_STATUS_LABEL[run.status] ?? run.status)
    : d.status === "upcoming"
      ? "Sắp mở"
      : d.status === "open"
        ? "Đang mở"
        : "Đã đóng · Chưa chốt";

  return (
    <PageTransition>
      <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6">
        <Button variant="ghost" size="sm" render={<Link href="/quan-tri/dot-nguyen-vong" />}>
          <ArrowLeft className="size-4" aria-hidden="true" /> Đợt nguyện vọng
        </Button>
        <PageHeader icon={ListOrdered} title={d.name} description={`${d.semester?.name ?? ""} · ${status} · ${d.wishCount} nguyện vọng`} />

        <section aria-labelledby="thong-tin-dot" className="space-y-1 rounded-2xl border bg-surface p-4 text-sm">
          <h2 id="thong-tin-dot" className="sr-only">
            Thông tin đợt
          </h2>
          <p>
            Nhận nguyện vọng {at(d.openAt)} → {at(d.closeAt)} · {d.targetCohorts.length ? `Khóa ${d.targetCohorts.join(", ")}` : "Mọi khóa"} ·{" "}
            {d.priority === "cohort" ? "ưu tiên khóa cũ" : "bốc thăm chung"} · tối đa {d.maxCourses} học phần
          </p>
          <p>
            Mã cam kết{" "}
            <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs" title={d.commitment}>
              {d.commitment.slice(0, 16)}…
            </code>{" "}
            <span className="text-muted-foreground">(công bố từ lúc tạo đợt — bí mật bốc thăm công bố khi ghi xong)</span>
          </p>
        </section>

        {d.overlap && !done && (
          <p role="alert" className="flex gap-2 rounded-xl border border-warning/40 bg-warning-subtle p-4 text-sm">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
            <span>
              {d.overlap.message} Chốt danh sách / phân bổ bị chặn tới khi đợt trực tiếp đó không còn trùng (thế giới đóng — người thua
              bốc thăm không được đi chen bằng đăng ký thẳng).
            </span>
          </p>
        )}

        {run ? (
          <>
            <RunOverview run={run} />
            <RunPanel periodId={d.id} run={run} serverNow={serverNow} />
            {done && <RunStats run={run} />}
            {run.status === "applied" && <AuditCheck runId={run.id} />}
            {done && <ResultsTable periodId={d.id} runId={run.id} query={query} />}
          </>
        ) : (
          <>
            {d.status === "closed" ? (
              <FreezePanel periodId={d.id} closeAt={d.closeAt} serverNow={serverNow} wishCount={d.wishCount} blocked={d.overlap !== null} />
            ) : (
              <p role="status" className="rounded-xl border border-info/30 bg-info/10 p-4 text-sm">
                {d.status === "open"
                  ? `Đợt đang mở tới ${at(d.closeAt)} — chốt danh sách được sau khi đóng 2 phút.`
                  : `Đợt chưa mở (mở lúc ${at(d.openAt)}).`}
              </p>
            )}
            <DryRunPanel periodId={d.id} />
          </>
        )}

        {!done && <DemandTable rows={d.demand} />}
      </div>
    </PageTransition>
  );
}
