import type { Metadata } from "next";
import { BookPlus, SearchX } from "lucide-react";
import Link from "next/link";
import { CourseFormDialog } from "@/components/features/admin/course/course-form-dialog";
import { DeleteCourseButton } from "@/components/features/admin/course/delete-course-button";
import { Pagination } from "@/components/features/admin/data-table/pagination";
import { SearchForm } from "@/components/features/admin/data-table/search-form";
import { EmptyState } from "@/components/features/common/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requirePageUser } from "@/lib/auth-guard";
import { listCourseOptions, listCourses, listFacultyOptions } from "@/server/services/course.service";
import { courseListQuerySchema } from "@/validations/course";
import { PageTransition } from "@/components/features/shell/page-transition";

export const metadata: Metadata = { title: "Học phần" };

/**
 * QUẢN LÝ HỌC PHẦN — MẪU trang CRUD quản trị (T1.14–T1.16 sao chép cấu trúc này):
 *  1. requirePageUser dòng đầu (bảo mật — xem CLAUDE.md mục 5)
 *  2. searchParams → Zod (catch giá trị rác) → service phân trang phía server
 *  3. Bảng render ở server; chỉ dialog tạo/sửa/xóa là Client Component
 *  4. Trạng thái: loading.tsx (skeleton) · rỗng (EmptyState, 2 trường hợp) · error.tsx (thử lại)
 */
export default async function CoursesPage({ searchParams }: PageProps<"/quan-tri/hoc-phan">) {
  await requirePageUser("admin");
  const query = courseListQuerySchema.parse(await searchParams);

  const [data, courseOptions, facultyOptions] = await Promise.all([
    listCourses(query),
    listCourseOptions(),
    listFacultyOptions(),
  ]);
  const keepParams: Record<string, string> = query.q ? { q: query.q } : {};

  return (
    <PageTransition>
      <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-2xl font-bold tracking-tight">Học phần</h1>
            <p className="text-sm text-muted-foreground">
              Danh mục học phần, số tín chỉ và học phần tiên quyết — dùng khi mở lớp và kiểm tra đăng ký.
            </p>
          </div>
          <CourseFormDialog courseOptions={courseOptions} facultyOptions={facultyOptions} />
        </header>

        <SearchForm defaultValue={query.q} placeholder="Tìm theo mã hoặc tên học phần…" label="Tìm học phần" />

        {data.total === 0 ? (
          query.q ? (
            <EmptyState
              icon={SearchX}
              title={`Không tìm thấy học phần cho “${query.q}”`}
              description="Kiểm tra lại chính tả hoặc tìm theo mã học phần, ví dụ IT2101."
              action={
                <Button variant="outline" render={<Link href="?" />}>
                  Xóa tìm kiếm
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={BookPlus}
              title="Chưa có học phần nào"
              description="Thêm học phần đầu tiên để bắt đầu."
              action={<CourseFormDialog courseOptions={courseOptions} facultyOptions={facultyOptions} />}
            />
          )
        ) : (
          <div className="space-y-4">
            <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-28">Mã</TableHead>
                    <TableHead>Tên học phần</TableHead>
                    <TableHead className="w-16 text-center">TC</TableHead>
                    <TableHead className="hidden md:table-cell">Tiên quyết</TableHead>
                    <TableHead className="hidden lg:table-cell">Khoa</TableHead>
                    <TableHead className="w-24 text-right">
                      <span className="sr-only">Thao tác</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((course) => (
                    <TableRow key={course.id}>
                      <TableCell className="font-mono text-sm font-medium">{course.code}</TableCell>
                      <TableCell className="max-w-xs whitespace-normal">{course.name}</TableCell>
                      <TableCell className="text-center tabular-nums">{course.credits}</TableCell>
                      <TableCell className="hidden md:table-cell">
                        {course.prerequisites.length === 0 ? (
                          <span className="text-sm text-muted-foreground">—</span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {course.prerequisites.map((p) => (
                              <Badge key={p.courseId} variant="secondary" className="font-mono">
                                {p.code}
                              </Badge>
                            ))}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="hidden text-sm text-muted-foreground lg:table-cell">
                        {course.facultyName ?? "—"}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          <CourseFormDialog course={course} courseOptions={courseOptions} facultyOptions={facultyOptions} />
                          <DeleteCourseButton id={course.id} code={course.code} name={course.name} />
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
