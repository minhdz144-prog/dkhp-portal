import { ExternalLink, Network } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { listPrograms } from "@/server/services/public.service";
import { PageTransition } from "@/components/features/shell/page-transition";

export const metadata: Metadata = { title: "Chương trình đào tạo" };

/** DANH MỤC NGÀNH + CTĐT (dữ liệu bảng ngành khóa 2025 của trường; ngành có CTĐT chi tiết → xem dạng cây). */
export default async function ProgramsPage() {
  const programs = await listPrograms();
  // 1 mã ngành có thể có NHIỀU chương trình (vd. 7480201: đại trà + các bản "chuẩn quốc tế") nhưng CTĐT dạng cây
  // gắn theo NGÀNH → mỗi ngành 1 thẻ, lấy tên chương trình gốc (tên ngắn nhất). Phát hiện bằng tests/e2e/a11y.spec.ts.
  const detailed = Object.values(
    programs
      .filter((p) => p.hasCurriculum)
      .reduce<Record<string, (typeof programs)[number]>>((acc, p) => {
        if (!acc[p.code] || p.name.length < acc[p.code].name.length) acc[p.code] = p;
        return acc;
      }, {}),
  );
  const ext = (url: string | null, label: string) =>
    url ? (
      <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm text-primary underline-offset-2 hover:underline">
        {label} <ExternalLink className="size-3" aria-hidden="true" />
        <span className="sr-only">(mở tab mới)</span>
      </a>
    ) : (
      <span className="text-sm text-muted-foreground">—</span>
    );

  return (
    <PageTransition>
      <div className="mx-auto max-w-7xl space-y-8 px-4 py-10 sm:px-6">
        <header className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Chương trình đào tạo</h1>
          <p className="max-w-3xl text-sm text-muted-foreground">
            {programs.length} ngành đào tạo trình độ đại học (khóa 2025). Trang của trường chỉ công bố CTĐT dạng tệp PDF;
            Ntt.site hiển thị CTĐT dạng cây cho {detailed.length} ngành (danh sách học phần mang tính tham khảo).
          </p>
        </header>

        {detailed.length > 0 && (
          <section aria-labelledby="ctdt-cay" className="space-y-3">
            <h2 id="ctdt-cay" className="text-base font-semibold">
              Xem CTĐT dạng cây
            </h2>
            <ul className="grid gap-4 sm:grid-cols-2">
              {detailed.map((p) => (
                <li key={p.code}>
                  <Link
                    href={`/chuong-trinh-dao-tao/${p.code}`}
                    className="flex h-full gap-4 rounded-2xl border bg-surface p-5 shadow-sm transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-primary-subtle text-primary">
                      <Network className="size-5" aria-hidden="true" />
                    </span>
                    <span>
                      <span className="block font-semibold">{p.name}</span>
                      <span className="text-sm text-muted-foreground">Mã ngành {p.code} · theo học kỳ, tín chỉ, học phần tiên quyết</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section aria-labelledby="danh-muc" className="space-y-3">
          <h2 id="danh-muc" className="text-base font-semibold">
            Danh mục ngành
          </h2>
          <div className="overflow-x-auto rounded-2xl border bg-card shadow-xs">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-24">Mã ngành</TableHead>
                  <TableHead>Tên ngành</TableHead>
                  <TableHead className="hidden lg:table-cell">Chuyên ngành</TableHead>
                  <TableHead className="w-32">CTĐT</TableHead>
                  <TableHead className="hidden w-32 md:table-cell">Quyết định</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {programs.map((p, i) => (
                  <TableRow key={`${p.code}-${i}`}>
                    <TableCell className="font-mono text-sm">{p.code}</TableCell>
                    <TableCell className="whitespace-normal">
                      <span className="font-medium">{p.name}</span>
                      {p.nameEn && <span className="block text-xs text-muted-foreground">{p.nameEn}</span>}
                    </TableCell>
                    <TableCell className="hidden max-w-sm text-sm whitespace-normal text-muted-foreground lg:table-cell">{p.specializations.join("; ") || "—"}</TableCell>
                    <TableCell>
                      {p.hasCurriculum ? (
                        <Link href={`/chuong-trinh-dao-tao/${p.code}`}>
                          <Badge className="bg-primary-subtle text-primary">Xem dạng cây</Badge>
                        </Link>
                      ) : (
                        ext(p.curriculumUrl, "PDF")
                      )}
                    </TableCell>
                    <TableCell className="hidden md:table-cell">{ext(p.decisionUrl, "Xem")}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <p className="text-xs text-muted-foreground">Nguồn: Phòng Quản lý Đào tạo – Trường ĐH Nguyễn Tất Thành. Liên kết PDF trỏ về tệp gốc của trường.</p>
        </section>
      </div>
    </PageTransition>
  );
}
