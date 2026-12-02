import { CalendarPlus, CalendarRange, SearchX } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ConfirmDeleteButton } from "@/components/features/admin/confirm-delete-button";
import { Pagination } from "@/components/features/admin/data-table/pagination";
import { SearchForm } from "@/components/features/admin/data-table/search-form";
import { SemesterFormDialog } from "@/components/features/admin/semester/semester-form-dialog";
import { EmptyState } from "@/components/features/common/empty-state";
import { PageHeader } from "@/components/features/shell/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requirePageUser } from "@/lib/auth-guard";
import { formatDateVN } from "@/lib/datetime";
import { formatVnd } from "@/lib/tuition";
import { deleteSemesterAction } from "@/server/actions/semester";
import { listSemesters } from "@/server/services/semester.service";
import { semesterListQuerySchema } from "@/validations/semester";
import { PageTransition } from "@/components/features/shell/page-transition";

export const metadata: Metadata = { title: "Học kỳ" };

/** QUẢN LÝ HỌC KỲ (T1.14) — theo MẪU trang /quan-tri/hoc-phan. */
export default async function SemestersPage({ searchParams }: PageProps<"/quan-tri/hoc-ky">) {
  await requirePageUser("admin"); // BẮT BUỘC dòng đầu (CLAUDE.md mục 5)
  const query = semesterListQuerySchema.parse(await searchParams);
  const data = await listSemesters(query);
  const keepParams: Record<string, string> = query.q ? { q: query.q } : {};

  return (
    <PageTransition>
      <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6">
        <PageHeader icon={CalendarRange}
          title="Học kỳ"
          description="Thời gian học kỳ, giới hạn tín chỉ mỗi sinh viên (luật 4) và học kỳ hiện tại."
          actions={<SemesterFormDialog />}
        />
        <SearchForm defaultValue={query.q} placeholder="Tìm theo mã hoặc tên học kỳ…" label="Tìm học kỳ" />

        {data.total === 0 ? (
          query.q ? (
            <EmptyState
              icon={SearchX}
              title={`Không tìm thấy học kỳ cho “${query.q}”`}
              description="Thử tìm theo mã, ví dụ 2026-2027-HK2."
              action={<Button variant="outline" render={<Link href="?" />}>Xóa tìm kiếm</Button>}
            />
          ) : (
            <EmptyState icon={CalendarPlus} title="Chưa có học kỳ nào" description="Tạo học kỳ trước khi mở lớp học phần và đợt đăng ký." action={<SemesterFormDialog />} />
          )
        ) : (
          <div className="space-y-4">
            <div className="overflow-hidden rounded-2xl border bg-card shadow-xs">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-40">Mã</TableHead>
                    <TableHead>Tên</TableHead>
                    <TableHead className="hidden md:table-cell">Thời gian</TableHead>
                    <TableHead className="w-28 text-center">Tín chỉ</TableHead>
                    <TableHead className="hidden w-32 text-right lg:table-cell">Học phí/TC</TableHead>
                    <TableHead className="hidden w-24 text-center sm:table-cell">Lớp / Đợt</TableHead>
                    <TableHead className="w-24 text-right"><span className="sr-only">Thao tác</span></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((s) => (
                    <TableRow key={s.id} data-state={s.isCurrent ? "selected" : undefined}>
                      <TableCell className="font-mono text-sm font-medium">{s.code}</TableCell>
                      <TableCell className="min-w-32 whitespace-normal">
                        <span className="flex flex-wrap items-center gap-2">
                          {s.name}
                          {s.isCurrent && <Badge className="bg-success-subtle text-success">Hiện tại</Badge>}
                        </span>
                      </TableCell>
                      <TableCell className="hidden text-sm tabular-nums md:table-cell">
                        {formatDateVN(new Date(s.startDate))} – {formatDateVN(new Date(s.endDate))}
                      </TableCell>
                      <TableCell className="text-center tabular-nums">{s.minCredits}–{s.maxCredits}</TableCell>
                      <TableCell className="hidden text-right tabular-nums lg:table-cell">
                        {s.tuitionPerCredit === undefined ? <span className="text-muted-foreground">—</span> : formatVnd(s.tuitionPerCredit)}
                      </TableCell>
                      <TableCell className="hidden text-center tabular-nums sm:table-cell">{s.classCount} / {s.periodCount}</TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          <SemesterFormDialog semester={s} />
                          <ConfirmDeleteButton
                            action={deleteSemesterAction}
                            id={s.id}
                            itemLabel={`học kỳ ${s.code}`}
                            description="Học kỳ sẽ bị xóa vĩnh viễn. Không thể xóa nếu đã có lớp học phần, đợt đăng ký, điểm hoặc đăng ký."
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
