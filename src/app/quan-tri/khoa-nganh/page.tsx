import { Building2, ExternalLink } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { MajorDialog } from "@/components/features/admin/catalog/major-dialog";
import { PageHeader } from "@/components/features/shell/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requirePageUser } from "@/lib/auth-guard";
import { getCatalog } from "@/server/services/catalog-admin.service";
import { PageTransition } from "@/components/features/shell/page-transition";

export const metadata: Metadata = { title: "Khoa – ngành" };

const TYPE_LABEL: Record<string, string> = { khoa: "Khoa", vien: "Viện", "trung-tam": "Trung tâm" };

/** DANH MỤC KHOA – NGÀNH. Khoa/viện lấy từ dữ liệu công khai của trường (chỉ xem); ngành sửa được tên + khoa quản lý. */
export default async function CatalogPage({ searchParams }: PageProps<"/quan-tri/khoa-nganh">) {
  await requirePageUser("admin"); // BẮT BUỘC dòng đầu (CLAUDE.md mục 5)
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const { faculties, majors } = await getCatalog(q);
  const facultyOptions = faculties.filter((f) => f.type !== "trung-tam").map((f) => ({ id: f.id, name: f.name }));

  return (
    <PageTransition>
      <div className="mx-auto w-full max-w-6xl space-y-8 p-4 sm:p-6">
        <PageHeader icon={Building2} title="Khoa – ngành" description="Đơn vị đào tạo và ngành. Gán ngành cho khoa để trang Khoa/Viện công khai hiển thị đúng." />

        <section aria-labelledby="nganh" className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h2 id="nganh" className="text-base font-semibold">
              Ngành <span className="font-normal text-muted-foreground">({majors.length})</span>
            </h2>
            {/* Điện thoại: ô tìm co giãn hết hàng (rộng cố định 256px từng đẩy nút "Tìm" ra ngoài ở 320px — 02/12) */}
            <form method="get" role="search" className="flex w-full gap-2 sm:w-auto">
              <label htmlFor="major-q" className="sr-only">
                Tìm ngành
              </label>
              <Input id="major-q" name="q" type="search" defaultValue={q} placeholder="Mã hoặc tên ngành…" className="min-w-0 flex-1 sm:w-64 sm:flex-none" />
              <Button type="submit" variant="secondary">
                Tìm
              </Button>
            </form>
          </div>
          <div className="overflow-hidden rounded-2xl border bg-card shadow-xs">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-24">Mã</TableHead>
                  <TableHead>Tên ngành</TableHead>
                  <TableHead className="hidden md:table-cell">Khoa quản lý</TableHead>
                  <TableHead className="hidden w-20 text-center sm:table-cell">SV</TableHead>
                  <TableHead className="w-28">CTĐT</TableHead>
                  <TableHead className="w-14 text-right">
                    <span className="sr-only">Thao tác</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {majors.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell className="font-mono text-sm">{m.code}</TableCell>
                    <TableCell className="whitespace-normal">
                      {m.name}
                      {m.nameEn && <span className="block text-xs text-muted-foreground">{m.nameEn}</span>}
                    </TableCell>
                    <TableCell className="hidden text-sm md:table-cell">{m.facultyName ?? <span className="text-muted-foreground">Chưa gán</span>}</TableCell>
                    <TableCell className="hidden text-center tabular-nums sm:table-cell">{m.studentCount}</TableCell>
                    <TableCell>
                      {m.hasCurriculum ? (
                        <Link href={`/chuong-trinh-dao-tao/${m.code}`} target="_blank">
                          <Badge className="bg-primary-subtle text-primary">Có (xem)</Badge>
                        </Link>
                      ) : (
                        <span className="text-sm text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <MajorDialog major={m} faculties={facultyOptions} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </section>

        <section aria-labelledby="don-vi" className="space-y-3">
          <h2 id="don-vi" className="text-base font-semibold">
            Khoa, viện, trung tâm <span className="font-normal text-muted-foreground">({faculties.length}) · dữ liệu công khai của trường</span>
          </h2>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {faculties.map((f) => (
              <li key={f.id} className="flex items-start gap-3 rounded-2xl border bg-surface p-4 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{f.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {TYPE_LABEL[f.type] ?? f.type} · {f.majorCount} ngành
                  </p>
                </div>
                {f.website && (
                  // Vùng chạm 40×40px (biểu tượng vẫn 16px; -m-3 giữ nguyên bố cục) — trước chỉ 16×16px, khó bấm bằng ngón tay
                  <a
                    href={f.website}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Website ${f.name}`}
                    className="-m-3 inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <ExternalLink className="size-4" aria-hidden="true" />
                  </a>
                )}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </PageTransition>
  );
}
