import { CalendarClock, CalendarPlus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { ConfirmDeleteButton } from "@/components/features/admin/confirm-delete-button";
import { Pagination } from "@/components/features/admin/data-table/pagination";
import { PeriodFormDialog } from "@/components/features/admin/registration-period/period-form-dialog";
import { EmptyState } from "@/components/features/common/empty-state";
import { PageHeader } from "@/components/features/shell/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requirePageUser } from "@/lib/auth-guard";
import { FirstVisitHint } from "@/components/features/guide/first-visit-hint";
import { formatDateTimeVN } from "@/lib/datetime";
import { deleteRegistrationPeriodAction } from "@/server/actions/registration-period";
import { resolveSemesterId } from "@/server/services/class-section.service";
import { listMajorOptions, listRegistrationPeriods } from "@/server/services/registration-period.service";
import { listSemesterOptions } from "@/server/services/semester.service";
import { registrationPeriodListQuerySchema, type PeriodStatus } from "@/validations/registration-period";
import { PageTransition } from "@/components/features/shell/page-transition";

export const metadata: Metadata = { title: "Đợt đăng ký" };

const STATUS: Record<PeriodStatus, { label: string; className: string }> = {
  upcoming: { label: "Sắp mở", className: "bg-info/10 text-info" },
  open: { label: "Đang mở", className: "bg-success-subtle text-success" },
  closed: { label: "Đã đóng", className: "bg-surface-muted text-muted-foreground" },
};

/** QUẢN LÝ ĐỢT ĐĂNG KÝ (T1.16) — theo MẪU /quan-tri/hoc-phan. */
export default async function PeriodsPage({ searchParams }: PageProps<"/quan-tri/dot-dang-ky">) {
  await requirePageUser("admin"); // BẮT BUỘC dòng đầu (CLAUDE.md mục 5)
  await connection(); // trạng thái đợt phụ thuộc giờ hiện tại → luôn tính theo request (không prerender)
  const now = new Date();
  const query = registrationPeriodListQuerySchema.parse(await searchParams);
  const [data, semesterOptions, majorOptions, currentSemesterId] = await Promise.all([
    listRegistrationPeriods(query, now),
    listSemesterOptions(),
    listMajorOptions(),
    resolveSemesterId(),
  ]);
  const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric" }).format(now));
  const cohortOptions = Array.from({ length: 5 }, (_, i) => year - 4 + i);
  const dialogProps = { semesterOptions, majorOptions, cohortOptions, defaultSemesterId: currentSemesterId ?? "" };
  const keepParams: Record<string, string> = query.semesterId ? { semesterId: query.semesterId } : {};

  return (
    <PageTransition>
      <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6">
        <FirstVisitHint screen="dot-dang-ky" />
        <PageHeader icon={CalendarClock}
          title="Đợt đăng ký"
          description="Thời gian mở/đóng, hạn hủy và đối tượng được đăng ký (luật 1)."
          actions={semesterOptions.length > 0 ? <PeriodFormDialog {...dialogProps} /> : undefined}
        />

        {semesterOptions.length === 0 ? (
          <EmptyState
            icon={CalendarPlus}
            title="Chưa có học kỳ nào"
            description="Cần tạo học kỳ trước khi tạo đợt đăng ký."
            action={<Button render={<Link href="/quan-tri/hoc-ky" />}>Đến trang Học kỳ</Button>}
          />
        ) : data.total === 0 ? (
          <EmptyState icon={CalendarClock} title="Chưa có đợt đăng ký nào" description="Tạo đợt để sinh viên bắt đầu đăng ký học phần." action={<PeriodFormDialog {...dialogProps} />} />
        ) : (
          <div className="space-y-4">
            <div className="overflow-hidden rounded-2xl border bg-card shadow-xs">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Đợt</TableHead>
                    <TableHead className="hidden md:table-cell">Thời gian</TableHead>
                    <TableHead className="hidden lg:table-cell">Đối tượng</TableHead>
                    <TableHead className="w-28" data-guide="dot.trang-thai">Trạng thái</TableHead>
                    <TableHead className="w-24 text-right">
                      <span className="sr-only">Thao tác</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell className="max-w-xs whitespace-normal">
                        <span className="block font-medium">{p.name}</span>
                        <span className="font-mono text-xs text-muted-foreground">{p.semesterCode}</span>
                      </TableCell>
                      <TableCell className="hidden text-sm tabular-nums md:table-cell">
                        <span className="block">Mở: {formatDateTimeVN(new Date(p.openAt))}</span>
                        <span className="block">Đóng: {formatDateTimeVN(new Date(p.closeAt))}</span>
                        <span className="block text-xs text-muted-foreground">Hạn hủy: {formatDateTimeVN(new Date(p.cancelDeadline ?? p.closeAt))}</span>
                      </TableCell>
                      <TableCell className="hidden max-w-xs text-sm whitespace-normal lg:table-cell">
                        <span className="block">{p.targetCohorts.length ? `Khóa ${p.targetCohorts.join(", ")}` : "Mọi khóa"}</span>
                        <span className="block text-xs text-muted-foreground">
                          {p.targetMajorNames.length ? p.targetMajorNames.join(", ") : "Mọi ngành"}
                        </span>
                      </TableCell>
                      <TableCell>
                        <Badge className={STATUS[p.status].className}>{STATUS[p.status].label}</Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          <PeriodFormDialog period={p} {...dialogProps} />
                          <ConfirmDeleteButton
                            action={deleteRegistrationPeriodAction}
                            id={p.id}
                            itemLabel={`đợt “${p.name}”`}
                            description="Đợt sẽ bị xóa vĩnh viễn (đăng ký đã có vẫn giữ nguyên). Không thể xóa đợt đang mở."
                          />
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <Pagination page={data.page} pageCount={data.pageCount} total={data.total} pageSize={data.pageSize} params={keepParams} />
          </div>
        )}
      </div>
    </PageTransition>
  );
}
