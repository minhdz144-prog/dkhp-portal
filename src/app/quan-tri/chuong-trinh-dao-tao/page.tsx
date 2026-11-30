import { ExternalLink, Network, Route } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/features/common/empty-state";
import { PageHeader } from "@/components/features/shell/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requirePageUser } from "@/lib/auth-guard";
import { listCurricula } from "@/server/services/catalog-admin.service";
import { PageTransition } from "@/components/features/shell/page-transition";

export const metadata: Metadata = { title: "Chương trình đào tạo" };

/**
 * CHƯƠNG TRÌNH ĐÀO TẠO (quản trị) — CHỈ XEM trong phạm vi khóa luận: CTĐT là dữ liệu mô phỏng nạp bằng
 * `npm run seed` từ data/ntt/curriculum-*.json. Trình soạn CTĐT → "Hướng phát triển".
 */
export default async function AdminCurriculaPage() {
  await requirePageUser("admin"); // BẮT BUỘC dòng đầu (CLAUDE.md mục 5)
  const rows = await listCurricula();
  return (
    <PageTransition>
      <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6">
        <PageHeader icon={Route} title="Chương trình đào tạo" description="CTĐT theo ngành và khóa — căn cứ xét kế hoạch học kỳ, tiến độ và học phần tiên quyết." />
        <p className="rounded-lg bg-warning-subtle px-4 py-3 text-sm">
          Danh sách học phần chỉ mang tính <strong>tham khảo</strong> (bản chính thức: tệp PDF của trường) — hiện chỉ xem, chưa chỉnh sửa trên giao diện.
        </p>
        {rows.length === 0 ? (
          <EmptyState icon={Route} title="Chưa có chương trình đào tạo" description="Chương trình đào tạo sẽ hiện ở đây khi được nạp vào hệ thống." />
        ) : (
          <div className="overflow-hidden rounded-2xl border bg-card shadow-xs">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Ngành</TableHead>
                  <TableHead className="w-20 text-center">Khóa</TableHead>
                  <TableHead className="hidden w-40 text-center sm:table-cell">Học kỳ · học phần</TableHead>
                  <TableHead className="w-20 text-center">Tín chỉ</TableHead>
                  <TableHead className="hidden w-28 md:table-cell">Nguồn</TableHead>
                  <TableHead className="w-28 text-right">
                    <span className="sr-only">Xem</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="whitespace-normal">
                      {r.majorName} <span className="font-mono text-xs text-muted-foreground">{r.majorCode}</span>
                    </TableCell>
                    <TableCell className="text-center tabular-nums">{r.cohort}</TableCell>
                    <TableCell className="hidden text-center tabular-nums sm:table-cell">
                      {r.semesters} · {r.courses}
                    </TableCell>
                    <TableCell className="text-center tabular-nums">{r.totalCredits}</TableCell>
                    <TableCell className="hidden md:table-cell">
                      {r.source === "mo-phong" ? <Badge className="bg-warning-subtle text-warning">Tham khảo</Badge> : <Badge className="bg-success-subtle text-success">Chính thức</Badge>}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" size="icon-sm" aria-label={`Xem CTĐT ${r.majorName} dạng cây`} render={<Link href={`/chuong-trinh-dao-tao/${r.majorCode}`} target="_blank" />}>
                          <Network aria-hidden="true" />
                        </Button>
                        {r.officialUrl && (
                          <Button variant="ghost" size="icon-sm" aria-label="CTĐT chính thức (PDF)" render={<a href={r.officialUrl} target="_blank" rel="noopener noreferrer" />}>
                            <ExternalLink aria-hidden="true" />
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
    </PageTransition>
  );
}
