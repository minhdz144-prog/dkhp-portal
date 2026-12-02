import { ExternalLink, Megaphone, SearchX } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ConfirmDeleteButton } from "@/components/features/admin/confirm-delete-button";
import { Pagination } from "@/components/features/admin/data-table/pagination";
import { NewsFormDialog } from "@/components/features/admin/news/news-form-dialog";
import { EmptyState } from "@/components/features/common/empty-state";
import { PageHeader } from "@/components/features/shell/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requirePageUser } from "@/lib/auth-guard";
import { formatDateVN } from "@/lib/datetime";
import { NEWS_CATEGORIES, newsCategoryName } from "@/lib/news-categories";
import { deleteNewsAction } from "@/server/actions/news";
import { listAdminNews } from "@/server/services/news-admin.service";
import { adminNewsQuerySchema } from "@/validations/news";
import { PageTransition } from "@/components/features/shell/page-transition";

export const metadata: Metadata = { title: "Tin tức" };

/** QUẢN LÝ TIN TỨC — theo MẪU CRUD; lưu xong cổng công khai cập nhật ngay (updateTag). */
export default async function AdminNewsPage({ searchParams }: PageProps<"/quan-tri/tin-tuc">) {
  await requirePageUser("admin"); // BẮT BUỘC dòng đầu (CLAUDE.md mục 5)
  const query = adminNewsQuerySchema.parse(await searchParams);
  const data = await listAdminNews(query);
  const keepParams: Record<string, string> = { ...(query.q ? { q: query.q } : {}), ...(query.category ? { category: query.category } : {}) };

  return (
    <PageTransition>
      <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6">
        <PageHeader icon={Megaphone} title="Tin tức" description="Đăng thông báo đào tạo; sửa, ẩn hoặc xóa tin. Thay đổi hiện ngay trên cổng công khai." actions={<NewsFormDialog />} />
        <form method="get" role="search" className="flex flex-wrap items-end gap-2">
          {/* Điện thoại: ô chọn chiếm hàng 1, ô Tìm + Lọc ở hàng 2 (rà 02/12) */}
          <label className="grid w-full gap-1 text-sm sm:w-auto">
            <span className="font-medium">Chuyên mục</span>
            <select name="category" defaultValue={query.category ?? ""} className="h-10 rounded-lg border border-input bg-card px-3 text-sm focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
              <option value="">Tất cả</option>
              {NEWS_CATEGORIES.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="grid min-w-0 flex-1 gap-1 text-sm sm:max-w-xs">
            <span className="font-medium">Tìm</span>
            <Input name="q" type="search" defaultValue={query.q} placeholder="Tiêu đề tin…" />
          </label>
          <Button type="submit" variant="secondary">
            Lọc
          </Button>
        </form>

        {data.total === 0 ? (
          query.q || query.category ? (
            <EmptyState icon={SearchX} title="Không có tin phù hợp" action={<Button variant="outline" render={<Link href="?" />}>Xóa bộ lọc</Button>} />
          ) : (
            <EmptyState icon={Megaphone} title="Chưa có tin nào" description="Đăng tin đầu tiên để bắt đầu." action={<NewsFormDialog />} />
          )
        ) : (
          <div className="space-y-4">
            <div className="overflow-hidden rounded-2xl border bg-card shadow-xs">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Tiêu đề</TableHead>
                    <TableHead className="hidden w-40 md:table-cell">Chuyên mục</TableHead>
                    <TableHead className="hidden w-28 sm:table-cell">Ngày đăng</TableHead>
                    <TableHead className="w-28">Trạng thái</TableHead>
                    <TableHead className="w-28 text-right">
                      <span className="sr-only">Thao tác</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((n) => (
                    <TableRow key={n.id}>
                      <TableCell className="max-w-md whitespace-normal">
                        <span className="line-clamp-2 font-medium">{n.title}</span>
                        <span className="text-xs text-muted-foreground">{n.isCrawled ? "Thu thập từ trang của trường" : "Do Phòng Đào tạo đăng trên Ntt.site"}</span>
                      </TableCell>
                      <TableCell className="hidden text-sm md:table-cell">{newsCategoryName(n.category)}</TableCell>
                      <TableCell className="hidden text-sm tabular-nums sm:table-cell">{formatDateVN(new Date(n.publishedAt))}</TableCell>
                      <TableCell>
                        {n.isPublished ? <Badge className="bg-success-subtle text-success">Đang hiện</Badge> : <Badge variant="outline">Đang ẩn</Badge>}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          {n.isPublished && (
                            <Button variant="ghost" size="icon-sm" aria-label={`Xem tin ${n.title} trên cổng công khai`} render={<Link href={`/thong-bao/bai/${n.slug}`} target="_blank" />}>
                              <ExternalLink aria-hidden="true" />
                            </Button>
                          )}
                          <NewsFormDialog news={n} />
                          <ConfirmDeleteButton action={deleteNewsAction} id={n.id} itemLabel="tin này" description={`“${n.title}” sẽ bị xóa khỏi cổng công khai. Muốn tạm ẩn thì dùng nút Sửa → bỏ chọn “Hiển thị”.`} />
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
