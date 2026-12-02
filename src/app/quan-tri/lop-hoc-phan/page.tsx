import { Ban, CalendarPlus, Download, School, SearchX } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { BulkCancelButton, CancelClassButton, ClassCancelProvider, ResumeCancelButton } from "@/components/features/admin/class-section/class-cancel-provider";
import { ClassSectionFormDialog } from "@/components/features/admin/class-section/class-section-form-dialog";
import { ReconcileSeatsButton } from "@/components/features/admin/class-section/reconcile-seats-button";
import { SeatMeter } from "@/components/features/admin/class-section/seat-meter";
import { ConfirmDeleteButton } from "@/components/features/admin/confirm-delete-button";
import { Pagination } from "@/components/features/admin/data-table/pagination";
import { EmptyState } from "@/components/features/common/empty-state";
import { PageHeader } from "@/components/features/shell/page-header";
import { PageTransition } from "@/components/features/shell/page-transition";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requirePageUser } from "@/lib/auth-guard";
import type { BulkCandidate } from "@/lib/class-cancel/cancel-loop";
import { formatDateTimeVN } from "@/lib/datetime";
import { cn } from "@/lib/utils";
import { deleteClassSectionAction, reconcileSeatCountsAction } from "@/server/actions/class-section";
import { dayLabel, formatWeeks } from "@/server/rules";
import { getCancelWindow, listClassSections, listLecturerOptions, resolveSemesterId, type ClassSectionRow } from "@/server/services/class-section.service";
import { listCourseOptions } from "@/server/services/course.service";
import { listSemesterOptions } from "@/server/services/semester.service";
import { classSectionListQuerySchema, type ClassSectionListQuery } from "@/validations/class-section";

export const metadata: Metadata = { title: "Lớp học phần" };

const FILTERS: { loc: ClassSectionListQuery["loc"]; label: string }[] = [
  { loc: undefined, label: "Tất cả" },
  { loc: "duoi-toi-thieu", label: "Dưới tối thiểu" },
  { loc: "da-huy", label: "Đã hủy" },
];

function href(params: Record<string, string | undefined>): string {
  const sp = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => Boolean(e[1])));
  return `?${sp.toString()}`;
}

const target = (s: ClassSectionRow) => ({
  id: s.id,
  code: s.code,
  courseCode: s.courseCode,
  courseName: s.courseName,
  enrolledCount: s.enrolledCount,
  capacity: s.capacity,
  minToOpen: s.minToOpen,
  waitingCount: s.waitingCount,
});

/** QUẢN LÝ LỚP HỌC PHẦN (T1.15) — theo MẪU /quan-tri/hoc-phan; lọc theo học kỳ (mặc định học kỳ hiện tại). Gđ 13: lọc
 * "Dưới tối thiểu" / "Đã hủy", hủy từng lớp + hủy hàng loạt lớp dưới tối thiểu (chỉ khi mọi đợt đã đóng ≥ 5′). */
export default async function ClassSectionsPage({ searchParams }: PageProps<"/quan-tri/lop-hoc-phan">) {
  await requirePageUser("admin"); // BẮT BUỘC dòng đầu (CLAUDE.md mục 5)
  const query = classSectionListQuerySchema.parse(await searchParams);
  const [semesterId, semesterOptions, courseOptions, lecturerOptions] = await Promise.all([
    resolveSemesterId(query.semesterId),
    listSemesterOptions(),
    listCourseOptions(),
    listLecturerOptions(),
  ]);

  if (!semesterId) {
    return (
      <PageTransition>
        <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6">
          <PageHeader icon={School} title="Lớp học phần" />
          <EmptyState
            icon={CalendarPlus}
            title="Chưa có học kỳ nào"
            description="Cần tạo học kỳ trước khi mở lớp học phần."
            action={<Button render={<Link href="/quan-tri/hoc-ky" />}>Đến trang Học kỳ</Button>}
          />
        </div>
      </PageTransition>
    );
  }

  const bulkMode = query.loc === "duoi-toi-thieu";
  const [data, win, candidates, everything] = await Promise.all([
    listClassSections({ ...query, semesterId }),
    getCancelWindow(semesterId),
    // hộp hủy hàng loạt: TOÀN BỘ lớp dưới tối thiểu khớp tìm kiếm (không theo trang) + số lớp còn mở mỗi học phần
    bulkMode ? listClassSections({ ...query, semesterId, page: 1, pageSize: 200 }) : null,
    bulkMode ? listClassSections({ semesterId, q: "", page: 1, pageSize: 200 }) : null,
  ]);
  const openPerCourse = new Map<string, number>();
  for (const s of everything?.items ?? []) if (s.status === "open") openPerCourse.set(s.courseId, (openPerCourse.get(s.courseId) ?? 0) + 1);
  const bulk: BulkCandidate[] = (candidates?.items ?? []).map((s) => ({ ...target(s), courseId: s.courseId, siblingsOpen: openPerCourse.get(s.courseId) ?? 1 }));

  const keepParams: Record<string, string> = { semesterId, ...(query.q ? { q: query.q } : {}), ...(query.loc ? { loc: query.loc } : {}) };
  const dialogProps = { defaultSemesterId: semesterId, semesterOptions, courseOptions, lecturerOptions };
  const semester = semesterOptions.find((s) => s.id === semesterId);
  const blockedReason = win.allowed ? null : win.message;

  return (
    <PageTransition>
      <ClassCancelProvider allowed={win.allowed} blockedReason={blockedReason} candidates={bulk}>
        <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6">
          <PageHeader icon={School}
            title="Lớp học phần"
            description="Mở lớp, phân công giảng viên, lịch học và sĩ số — dữ liệu đầu vào của luật trùng lịch và sĩ số."
            actions={
              <div className="flex flex-wrap gap-2">
                {bulkMode && <BulkCancelButton />}
                <ReconcileSeatsButton action={reconcileSeatCountsAction} semesterId={semesterId} />
                <ClassSectionFormDialog {...dialogProps} />
              </div>
            }
          />

          {/* Form GET thuần: đổi học kỳ / tìm kiếm chạy cả khi chưa tải JavaScript */}
          <form method="get" className="flex flex-wrap items-end gap-2" role="search">
            {query.loc && <input type="hidden" name="loc" value={query.loc} />}
            {/* Điện thoại: ô chọn chiếm hàng 1, ô Tìm + Lọc ở hàng 2 (trước 02/12 ô Tìm bị ép còn ~40px ở 390px) */}
            <label className="grid w-full gap-1 text-sm sm:w-auto">
              <span className="font-medium">Học kỳ</span>
              <select
                name="semesterId"
                defaultValue={semesterId}
                className="h-10 rounded-lg border border-input bg-card px-3 text-sm focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                {semesterOptions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code}
                    {s.isCurrent ? " (hiện tại)" : ""}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid min-w-0 flex-1 gap-1 text-sm sm:max-w-xs">
              <span className="font-medium">Tìm</span>
              <Input name="q" type="search" defaultValue={query.q} placeholder="Mã lớp, mã/tên học phần…" />
            </label>
            <Button type="submit" variant="secondary">
              Lọc
            </Button>
          </form>

          <nav aria-label="Lọc lớp theo trạng thái" className="flex flex-wrap gap-2">
            {FILTERS.map((f) => {
              const active = f.loc === query.loc;
              return (
                <Link
                  key={f.label}
                  href={href({ semesterId, q: query.q || undefined, loc: f.loc })}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "inline-flex min-h-9 items-center rounded-full border px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                    active ? "border-primary bg-primary-subtle text-primary" : "bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  {f.label}
                </Link>
              );
            })}
          </nav>

          {!win.allowed && (
            <p role="status" className="flex items-start gap-2 rounded-lg border bg-surface-muted px-3 py-2 text-sm text-muted-foreground">
              <Ban className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>
                <strong className="font-medium text-foreground">Chưa hủy lớp được:</strong> {win.message}
              </span>
            </p>
          )}

          {data.total === 0 ? (
            query.q ? (
              <EmptyState
                icon={SearchX}
                title={`Không tìm thấy lớp cho “${query.q}”`}
                description={`Trong học kỳ ${semester?.code ?? ""}.`}
                action={<Button variant="outline" render={<Link href={href({ semesterId, loc: query.loc })} />}>Xóa tìm kiếm</Button>}
              />
            ) : query.loc === "duoi-toi-thieu" ? (
              <EmptyState icon={School} title="Không có lớp dưới tối thiểu" description={`Mọi lớp đang mở của học kỳ ${semester?.code ?? ""} đều đạt sĩ số tối thiểu để mở lớp.`} />
            ) : query.loc === "da-huy" ? (
              <EmptyState icon={School} title="Chưa có lớp nào bị hủy" description={`Học kỳ ${semester?.code ?? ""} chưa hủy lớp nào.`} />
            ) : (
              <EmptyState
                icon={School}
                title={`Học kỳ ${semester?.code ?? ""} chưa mở lớp nào`}
                description="Mở lớp đầu tiên để sinh viên có thể đăng ký."
                action={<ClassSectionFormDialog {...dialogProps} />}
              />
            )
          ) : (
            <div className="space-y-4">
              <div className="overflow-hidden rounded-2xl border bg-card shadow-xs">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-32">Mã lớp</TableHead>
                      <TableHead>Học phần</TableHead>
                      <TableHead className="hidden lg:table-cell">Giảng viên</TableHead>
                      <TableHead className="hidden md:table-cell">Lịch học</TableHead>
                      <TableHead className="w-28">Sĩ số</TableHead>
                      <TableHead className="w-32 text-right">
                        <span className="sr-only">Thao tác</span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.items.map((s) => {
                      const cancelled = s.status === "cancelled";
                      const c = s.cancellation;
                      return (
                        <TableRow key={s.id}>
                          <TableCell className="font-mono text-sm font-medium">
                            {s.code}
                            {cancelled && (
                              <Badge variant="destructive" className="ml-2">
                                Đã hủy
                              </Badge>
                            )}
                          </TableCell>
                          {/* min-w-40: điện thoại không bóp cột tên còn 1 chữ/dòng — bảng cuộn ngang trong khung thay vào đó */}
                          <TableCell className="max-w-xs min-w-40 whitespace-normal">
                            <span className="block">{s.courseName}</span>
                            <span className="text-xs text-muted-foreground tabular-nums">
                              {s.courseCode} · {s.credits} TC
                            </span>
                            {cancelled && c && (
                              <span className="mt-1 block text-xs text-muted-foreground" data-testid="cancel-info">
                                {c.reasonLabel}
                                {c.note ? ` — ${c.note}` : ""}
                                {c.at ? ` · ${formatDateTimeVN(new Date(c.at))}` : ""}
                                {c.byUsername ? ` · bởi ${c.byUsername}` : ""}
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="hidden text-sm lg:table-cell">
                            {s.lecturerName ?? <span className="text-muted-foreground">Chưa phân công</span>}
                          </TableCell>
                          <TableCell className="hidden text-sm md:table-cell">
                            <ul className="space-y-0.5">
                              {s.schedule.map((slot, i) => (
                                <li key={i} className="tabular-nums">
                                  {dayLabel(slot.dayOfWeek)}, tiết {slot.startPeriod}–{slot.endPeriod}
                                  {slot.room && <span className="text-muted-foreground"> · {slot.room}</span>}
                                  <span className="block text-xs text-muted-foreground">Tuần {formatWeeks(slot.weeks)}</span>
                                </li>
                              ))}
                            </ul>
                          </TableCell>
                          <TableCell>
                            <SeatMeter enrolled={s.enrolledCount} capacity={s.capacity} />
                            {s.waitingCount > 0 && <span className="mt-1 block text-xs font-medium text-info tabular-nums">{s.waitingCount} SV đang chờ</span>}
                            {!cancelled && s.enrolledCount < s.minToOpen && (
                              <span className="mt-1 block text-xs text-warning tabular-nums">Dưới tối thiểu {s.minToOpen}</span>
                            )}
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex items-center justify-end gap-1">
                              {s.enrolledCount > 0 && (
                                <Button variant="ghost" size="icon-sm" render={<a href={`/quan-tri/lop-hoc-phan/${s.id}/danh-sach.csv`} download aria-label={`Tải danh sách lớp ${s.code} (CSV)`} title="Tải danh sách (CSV)" />}>
                                  <Download aria-hidden="true" />
                                </Button>
                              )}
                              {cancelled ? (
                                s.pending && <ResumeCancelButton target={target(s)} />
                              ) : (
                                <>
                                  <ClassSectionFormDialog section={s} {...dialogProps} />
                                  <CancelClassButton target={target(s)} />
                                  <ConfirmDeleteButton
                                    action={deleteClassSectionAction}
                                    id={s.id}
                                    itemLabel={`lớp ${s.code}`}
                                    description="Lớp sẽ bị xóa vĩnh viễn. Không thể xóa lớp đã có sinh viên đăng ký hoặc đã có điểm."
                                  />
                                </>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
              <Pagination page={data.page} pageCount={data.pageCount} total={data.total} pageSize={data.pageSize} params={keepParams} />
            </div>
          )}
        </div>
      </ClassCancelProvider>
    </PageTransition>
  );
}
