import { CalendarPlus, ListOrdered } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { RUN_STATUS_LABEL } from "@/components/features/admin/allocation/allocation-blocks";
import { PreferencePeriodFormDialog } from "@/components/features/admin/allocation/period-form-dialog";
import { ConfirmDeleteButton } from "@/components/features/admin/confirm-delete-button";
import { EmptyState } from "@/components/features/common/empty-state";
import { PageHeader } from "@/components/features/shell/page-header";
import { PageTransition } from "@/components/features/shell/page-transition";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requirePageUser } from "@/lib/auth-guard";
import { formatDateTimeVN } from "@/lib/datetime";
import { deletePreferencePeriodAction } from "@/server/actions/allocation";
import { listPreferencePeriods, type PreferencePeriodRow } from "@/server/services/allocation.service";
import { listMajorOptions } from "@/server/services/registration-period.service";
import { listSemesterOptions } from "@/server/services/semester.service";

export const metadata: Metadata = { title: "Đợt nguyện vọng" };

const TONE = {
  info: "bg-info/10 text-info",
  ok: "bg-success-subtle text-success",
  warn: "bg-warning-subtle text-warning",
  muted: "bg-surface-muted text-muted-foreground",
} as const;

/** Trạng thái gộp đợt + lần chạy: Sắp mở / Đang mở / Đã đóng · Chưa chốt / Đã chốt / Đã phân bổ / Đang ghi x/y / Đã xong / Đã dừng. */
function statusOf(p: PreferencePeriodRow): { label: string; tone: keyof typeof TONE } {
  const run = p.run;
  if (run) {
    if (run.status === "applying") return { label: `Đang ghi ${run.progress.applied}/${run.progress.total}`, tone: "warn" };
    if (run.status === "applied") return { label: "Đã xong", tone: "ok" };
    if (run.status === "stopped") return { label: "Đã dừng", tone: "muted" };
    return { label: RUN_STATUS_LABEL[run.status] ?? run.status, tone: "warn" };
  }
  if (p.status === "upcoming") return { label: "Sắp mở", tone: "info" };
  if (p.status === "open") return { label: "Đang mở", tone: "ok" };
  return { label: "Đã đóng · Chưa chốt", tone: "warn" };
}

/** ĐỢT NGUYỆN VỌNG (Gđ 12) — danh sách + tạo/sửa/xóa. Bước chốt → phân bổ → ghi ở trang chi tiết. */
export default async function PreferencePeriodsPage() {
  await requirePageUser("admin"); // BẮT BUỘC dòng đầu (CLAUDE.md mục 5)
  await connection(); // trạng thái đợt phụ thuộc giờ hiện tại
  const now = new Date();
  const [periods, majorOptions, semesterOptions] = await Promise.all([listPreferencePeriods(), listMajorOptions(), listSemesterOptions()]);
  const current = semesterOptions.find((s) => s.isCurrent);
  const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric" }).format(now));
  const cohortOptions = Array.from({ length: 5 }, (_, i) => year - 4 + i);
  const majorName = new Map(majorOptions.map((m) => [m.id, m.name]));
  const dialogProps = current ? { semester: { id: current.id, code: current.code }, majorOptions, cohortOptions } : null;

  return (
    <PageTransition>
      <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6">
        <PageHeader icon={ListOrdered}
          title="Đợt nguyện vọng"
          description="Sinh viên xếp học phần theo thứ tự ưu tiên; khi đóng: chốt danh sách → bốc thăm công khai → xếp lớp lần lượt từng người — ai cũng tự kiểm được."
          actions={dialogProps && periods.length > 0 ? <PreferencePeriodFormDialog {...dialogProps} /> : undefined}
        />

        {!dialogProps ? (
          <EmptyState
            icon={CalendarPlus}
            title="Chưa có học kỳ hiện tại"
            description="Đợt nguyện vọng chỉ tạo cho học kỳ hiện tại."
            action={<Button render={<Link href="/quan-tri/hoc-ky" />}>Đến trang Học kỳ</Button>}
          />
        ) : periods.length === 0 ? (
          <EmptyState
            icon={ListOrdered}
            title="Chưa có đợt nguyện vọng nào"
            description="Tạo đợt để sinh viên nộp nguyện vọng; đợt không được trùng thời gian với đợt đăng ký trực tiếp của cùng đối tượng."
            action={<PreferencePeriodFormDialog {...dialogProps} />}
          />
        ) : (
          <div className="overflow-hidden rounded-2xl border bg-card shadow-xs">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Đợt</TableHead>
                  <TableHead className="hidden md:table-cell">Thời gian</TableHead>
                  <TableHead className="hidden lg:table-cell">Đối tượng</TableHead>
                  <TableHead className="text-right">Nguyện vọng</TableHead>
                  <TableHead className="w-36">Trạng thái</TableHead>
                  <TableHead className="w-28 text-right">
                    <span className="sr-only">Thao tác</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {periods.map((p) => {
                  const st = statusOf(p);
                  const editable = p.status !== "closed" && !p.runId;
                  return (
                    <TableRow key={p.id}>
                      <TableCell className="max-w-xs whitespace-normal">
                        <Link href={`/quan-tri/dot-nguyen-vong/${p.id}`} className="block font-medium text-primary underline-offset-4 hover:underline">
                          {p.name}
                        </Link>
                        <span className="font-mono text-xs text-muted-foreground">{p.semesterCode}</span>
                      </TableCell>
                      <TableCell className="hidden text-sm tabular-nums md:table-cell">
                        <span className="block">Mở: {formatDateTimeVN(new Date(p.openAt))}</span>
                        <span className="block">Đóng: {formatDateTimeVN(new Date(p.closeAt))}</span>
                      </TableCell>
                      <TableCell className="hidden max-w-xs text-sm whitespace-normal lg:table-cell">
                        <span className="block">{p.targetCohorts.length ? `Khóa ${p.targetCohorts.join(", ")}` : "Mọi khóa"}</span>
                        <span className="block text-xs text-muted-foreground">
                          {p.targetMajorIds.length ? p.targetMajorIds.map((m) => majorName.get(m) ?? "?").join(", ") : "Mọi ngành"} ·{" "}
                          {p.priority === "cohort" ? "ưu tiên khóa cũ" : "bốc thăm chung"} · tối đa {p.maxCourses} HP
                        </span>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{p.wishCount}</TableCell>
                      <TableCell>
                        <Badge className={TONE[st.tone]}>{st.label}</Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          {editable && <PreferencePeriodFormDialog period={p} {...dialogProps} />}
                          <ConfirmDeleteButton
                            action={deletePreferencePeriodAction}
                            id={p.id}
                            itemLabel={`đợt “${p.name}”`}
                            description="Đợt sẽ bị xóa vĩnh viễn. Không xóa được đợt đang mở, hoặc đợt đã đóng mà có nguyện vọng / đã chốt."
                          />
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
    </PageTransition>
  );
}
