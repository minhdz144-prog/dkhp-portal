import { ScrollText } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { Pagination } from "@/components/features/admin/data-table/pagination";
import { EmptyState } from "@/components/features/common/empty-state";
import { PageHeader } from "@/components/features/shell/page-header";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requirePageUser } from "@/lib/auth-guard";
import { ACTOR_LABEL, AUDIT_LABEL, TARGET_LABEL } from "@/lib/audit-labels";
import { formatDateTimeVN } from "@/lib/datetime";
import { cn } from "@/lib/utils";
import { listAuditLogs } from "@/server/services/dashboard.service";
import { PageTransition } from "@/components/features/shell/page-transition";

export const metadata: Metadata = { title: "Nhật ký hệ thống" };

const GROUPS = [
  { value: "all", label: "Tất cả" },
  { value: "enrollment", label: "Đăng ký / hủy" },
  { value: "grade", label: "Điểm" },
  { value: "admin", label: "Quản trị" },
  { value: "payment", label: "Thanh toán" },
] as const;

const querySchema = z.object({
  nhom: z.enum(["all", "enrollment", "grade", "admin", "payment"]).catch("all"),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
});

/** NHẬT KÝ HỆ THỐNG (AuditLog) — luật 7: mọi thao tác đăng ký/hủy/điểm/quản trị đều có dấu vết. Chỉ đọc. */
export default async function AuditPage({ searchParams }: PageProps<"/quan-tri/nhat-ky">) {
  await requirePageUser("admin"); // BẮT BUỘC dòng đầu (CLAUDE.md mục 5)
  const q = querySchema.parse(await searchParams);
  const data = await listAuditLogs({ group: q.nhom, page: q.page, pageSize: 30 });

  return (
    <PageTransition>
      <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6">
        <PageHeader icon={ScrollText} title="Nhật ký hệ thống" description="Ghi trong cùng transaction với thao tác — không có thao tác thành công nào thiếu nhật ký. Chỉ ghi thêm, không sửa/xóa." />
        <nav aria-label="Lọc nhật ký">
          <ul className="flex flex-wrap gap-2">
            {GROUPS.map((g) => (
              <li key={g.value}>
                <Link
                  href={g.value === "all" ? "?" : `?nhom=${g.value}`}
                  aria-current={q.nhom === g.value ? "page" : undefined}
                  className={cn(
                    "inline-flex h-9 items-center rounded-full border px-4 text-sm font-medium",
                    q.nhom === g.value ? "border-primary bg-primary-subtle text-primary" : "bg-surface text-muted-foreground hover:bg-surface-muted",
                  )}
                >
                  {g.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        {data.total === 0 ? (
          <EmptyState icon={ScrollText} title="Chưa có nhật ký" description="Nhật ký xuất hiện khi có thao tác đăng ký, nhập điểm hoặc quản trị." />
        ) : (
          <div className="space-y-4">
            <div className="overflow-x-auto rounded-2xl border bg-card shadow-xs">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-40">Thời điểm</TableHead>
                    <TableHead className="w-36">Hành động</TableHead>
                    <TableHead className="w-32">Người thực hiện</TableHead>
                    <TableHead className="hidden w-32 md:table-cell">Đối tượng</TableHead>
                    <TableHead>Chi tiết</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="text-sm tabular-nums">{formatDateTimeVN(new Date(r.at))}</TableCell>
                      <TableCell className="font-medium">{AUDIT_LABEL[r.action] ?? r.action}</TableCell>
                      <TableCell className="text-sm">{ACTOR_LABEL[r.actorRole] ?? r.actorRole}</TableCell>
                      <TableCell className="hidden text-sm text-muted-foreground md:table-cell">{TARGET_LABEL[r.targetType] ?? r.targetType}</TableCell>
                      <TableCell className="text-sm whitespace-normal text-muted-foreground">{r.summary || "—"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <Pagination page={data.page} pageCount={data.pageCount} total={data.total} pageSize={data.pageSize} params={q.nhom === "all" ? {} : { nhom: q.nhom }} />
          </div>
        )}
      </div>
    </PageTransition>
  );
}
