import { SearchX, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Pagination } from "@/components/features/admin/data-table/pagination";
import { ContactDialog } from "@/components/features/admin/users/contact-dialog";
import { CreateUserDialog, EditLecturerDialog, EditStudentDialog, ResetPasswordButton } from "@/components/features/admin/users/user-dialogs";
import { EmptyState } from "@/components/features/common/empty-state";
import { PageHeader } from "@/components/features/shell/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requirePageUser } from "@/lib/auth-guard";
import { cn } from "@/lib/utils";
import { getAccountPolicy, listLecturers, listMajorAndFacultyOptions, listStudents } from "@/server/services/user-admin.service";
import { STUDENT_STATUSES, userListQuerySchema } from "@/validations/user";
import { PageTransition } from "@/components/features/shell/page-transition";

export const metadata: Metadata = { title: "Người dùng" };

/** QUẢN LÝ NGƯỜI DÙNG — sinh viên / giảng viên: tìm, thêm (mật khẩu tạm / ban đầu), email & ngày sinh, sửa hồ sơ + tình trạng, đặt lại mật khẩu. */
export default async function UsersPage({ searchParams }: PageProps<"/quan-tri/nguoi-dung">) {
  await requirePageUser("admin"); // BẮT BUỘC dòng đầu (CLAUDE.md mục 5)
  const query = userListQuerySchema.parse(await searchParams);
  const tab = query["vai-tro"];
  const kind = tab === "sinh-vien" ? "student" : "lecturer";
  const [options, policy, students, lecturers] = await Promise.all([
    listMajorAndFacultyOptions(),
    getAccountPolicy(),
    tab === "sinh-vien" ? listStudents(query.q, query.page, query.pageSize) : null,
    tab === "giang-vien" ? listLecturers(query.q, query.page, query.pageSize) : null,
  ]);
  const data = students ?? lecturers!;
  const statusLabel = Object.fromEntries(STUDENT_STATUSES.map((s) => [s.value, s.label]));
  const keepParams: Record<string, string> = { "vai-tro": tab, ...(query.q ? { q: query.q } : {}) };

  return (
    <PageTransition>
      <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6">
        <PageHeader icon={Users}
          title="Người dùng"
          description="Tài khoản sinh viên và giảng viên. Mật khẩu cấp mới / đặt lại chỉ hiển thị một lần và phải đổi ở lần đăng nhập đầu."
          actions={<CreateUserDialog key={kind} kind={kind} majors={options.majors} faculties={options.faculties} policy={policy} />}
        />
        <nav aria-label="Loại người dùng">
          <ul className="flex gap-2">
            {[
              { v: "sinh-vien", label: "Sinh viên" },
              { v: "giang-vien", label: "Giảng viên" },
            ].map((t) => (
              <li key={t.v}>
                <Link
                  href={`?vai-tro=${t.v}`}
                  aria-current={tab === t.v ? "page" : undefined}
                  className={cn("inline-flex h-9 items-center rounded-full border px-4 text-sm font-medium", tab === t.v ? "border-primary bg-primary-subtle text-primary" : "bg-surface text-muted-foreground hover:bg-surface-muted")}
                >
                  {t.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <form method="get" role="search" className="flex max-w-md gap-2">
          <input type="hidden" name="vai-tro" value={tab} />
          <label htmlFor="user-q" className="sr-only">
            Tìm người dùng
          </label>
          <Input id="user-q" name="q" type="search" defaultValue={query.q} placeholder={tab === "sinh-vien" ? "Mã SV, họ tên, lớp…" : "Mã GV, họ tên…"} />
          <Button type="submit" variant="secondary">
            Tìm
          </Button>
        </form>

        {data.total === 0 ? (
          query.q ? (
            <EmptyState icon={SearchX} title={`Không tìm thấy “${query.q}”`} action={<Button variant="outline" render={<Link href={`?vai-tro=${tab}`} />}>Xóa tìm kiếm</Button>} />
          ) : (
            <EmptyState icon={Users} title="Chưa có người dùng" description="Thêm tài khoản sinh viên, giảng viên để bắt đầu." />
          )
        ) : (
          <div className="space-y-4">
            <div className="overflow-hidden rounded-2xl border bg-card shadow-xs">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-32">Mã</TableHead>
                    <TableHead>Họ và tên</TableHead>
                    <TableHead className="hidden md:table-cell">{tab === "sinh-vien" ? "Ngành · khóa · lớp" : "Khoa"}</TableHead>
                    {tab === "sinh-vien" && <TableHead className="w-28">Tình trạng</TableHead>}
                    <TableHead className="w-32 text-right">
                      <span className="sr-only">Thao tác</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {students?.items.map((s) => (
                    <TableRow key={s.id}>
                      <TableCell className="font-mono text-sm">{s.code}</TableCell>
                      <TableCell>{s.fullName}</TableCell>
                      <TableCell className="hidden text-sm text-muted-foreground md:table-cell">
                        {s.majorName} · K{s.cohort} · {s.className || "—"}
                      </TableCell>
                      <TableCell>
                        <Badge className={s.status === "dang-hoc" ? "bg-success-subtle text-success" : "bg-warning-subtle text-warning"}>{statusLabel[s.status] ?? s.status}</Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          <EditStudentDialog student={s} />
                          <ContactDialog kind="student" id={s.id} username={s.code} emailDomains={policy.emailDomains} />
                          <ResetPasswordButton kind="student" id={s.id} username={s.code} />
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                  {lecturers?.items.map((l) => (
                    <TableRow key={l.id}>
                      <TableCell className="font-mono text-sm">{l.code}</TableCell>
                      <TableCell>
                        {l.academicTitle && <span className="text-muted-foreground">{l.academicTitle} </span>}
                        {l.fullName}
                      </TableCell>
                      <TableCell className="hidden text-sm text-muted-foreground md:table-cell">{l.facultyName}</TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          <EditLecturerDialog lecturer={l} faculties={options.faculties} />
                          <ContactDialog kind="lecturer" id={l.id} username={l.code} emailDomains={policy.emailDomains} />
                          <ResetPasswordButton kind="lecturer" id={l.id} username={l.code} />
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
