import { CalendarRange, Download, SearchX, Wallet } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Pagination } from "@/components/features/admin/data-table/pagination";
import { RefundDialog } from "@/components/features/admin/tuition/refund-dialog";
import { EmptyState } from "@/components/features/common/empty-state";
import { PageHeader } from "@/components/features/shell/page-header";
import { PageTransition } from "@/components/features/shell/page-transition";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requirePageUser } from "@/lib/auth-guard";
import { formatDateVN } from "@/lib/datetime";
import { formatVnd, tuitionStatusLabel, type TuitionStatus } from "@/lib/tuition";
import { cn } from "@/lib/utils";
import { listTuitionAccounts, TUITION_PAGE_SIZE } from "@/server/services/tuition.service";
import { tuitionAccountsQuerySchema, type TuitionLoc } from "@/validations/tuition";

export const metadata: Metadata = { title: "Công nợ học phí" };

const WRAP = "mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6";

const FILTERS: { loc: TuitionLoc; label: string; count?: "owing" | "settled" | "credit" | "review" }[] = [
  { loc: "tat-ca", label: "Tất cả" },
  { loc: "con-no", label: "Còn nợ", count: "owing" },
  { loc: "da-du", label: "Đã đủ", count: "settled" },
  { loc: "thua", label: "Thừa", count: "credit" },
  // P3: giao dịch VNPay báo đảo/nghi ngờ (đã trừ tiền, chưa tính đã thu) — PĐT đối soát với VNPay ngoài hệ thống
  { loc: "doi-soat", label: "Cần đối soát", count: "review" },
];

const STATUS_CLASS: Record<TuitionStatus, string> = {
  owing: "bg-warning-subtle text-warning",
  settled: "bg-success-subtle text-success",
  credit: "bg-info-subtle text-info",
};

function href(params: Record<string, string | undefined>): string {
  const sp = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => Boolean(e[1])));
  return `?${sp.toString()}`;
}

/**
 * CÔNG NỢ HỌC PHÍ (Gđ 14, P2 — chỉ đọc). Sổ cái TÍNH ở máy chủ: phải thu = Σ tín chỉ đã đăng ký × đơn giá. Ô tổng là của TOÀN
 * học kỳ (không theo lọc/trang); lọc + từ khóa giữ khi phân trang; CSV = mọi SV của học kỳ.
 */
export default async function TuitionAccountsPage({ searchParams }: PageProps<"/quan-tri/hoc-phi">) {
  await requirePageUser("admin"); // BẮT BUỘC dòng đầu (CLAUDE.md mục 5)
  const query = tuitionAccountsQuerySchema.parse(await searchParams);
  const data = await listTuitionAccounts(query);

  if (!data || !data.semester) {
    return (
      <PageTransition>
        <div className={WRAP}>
          <PageHeader icon={Wallet} title="Công nợ học phí" />
          <EmptyState
            icon={CalendarRange}
            title={data ? "Chưa có học kỳ nào" : "Không tìm thấy học kỳ"}
            description="Chọn học kỳ ở trang Học kỳ và đặt đơn giá 1 tín chỉ."
            action={<Button variant="outline" render={<Link href={data ? "/quan-tri/hoc-ky" : "/quan-tri/hoc-phi"} />}>{data ? "Đến trang Học kỳ" : "Xem học kỳ mặc định"}</Button>}
          />
        </div>
      </PageTransition>
    );
  }

  const { semester, summary } = data;
  const hk = semester.id;
  const keep: Record<string, string> = { hk, ...(query.q ? { q: query.q } : {}), ...(query.loc !== "tat-ca" ? { loc: query.loc } : {}) };
  const csvHref = `/quan-tri/hoc-phi/cong-no.csv?hk=${hk}`;

  return (
    <PageTransition>
      <div className={WRAP}>
        <PageHeader icon={Wallet}
          title="Công nợ học phí"
          description="Phải thu tính từ các lớp sinh viên đang đăng ký × đơn giá tín chỉ của học kỳ."
          actions={
            data.published && summary.students.total > 0 ? (
              <Button variant="outline" render={<a href={csvHref} download />}>
                <Download aria-hidden="true" />
                Tải CSV
              </Button>
            ) : undefined
          }
        />

        {/* Form GET thuần: đổi học kỳ / tìm kiếm chạy cả khi chưa tải JavaScript */}
        <form method="get" className="flex flex-wrap items-end gap-2" role="search">
          {query.loc !== "tat-ca" && <input type="hidden" name="loc" value={query.loc} />}
          {/* Điện thoại: ô chọn chiếm hàng 1, ô Tìm + Lọc ở hàng 2 (trước 02/12 ô Tìm bị ép còn ~40px ở 390px) */}
          <label className="grid w-full gap-1 text-sm sm:w-auto">
            <span className="font-medium">Học kỳ</span>
            <select
              name="hk"
              defaultValue={hk}
              className="h-10 rounded-lg border border-input bg-card px-3 text-sm focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              {(data.semesters.some((s) => s.id === hk) ? data.semesters : [semester, ...data.semesters]).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code}
                  {s.isCurrent ? " (hiện tại)" : ""}
                  {s.tuitionPerCredit === undefined ? " — chưa có đơn giá" : ""}
                </option>
              ))}
            </select>
          </label>
          <label className="grid min-w-0 flex-1 gap-1 text-sm sm:max-w-xs">
            <span className="font-medium">Tìm</span>
            <Input name="q" type="search" defaultValue={query.q} placeholder="Mã SV hoặc họ tên…" />
          </label>
          <Button type="submit" variant="secondary">
            Lọc
          </Button>
        </form>

        {!data.published ? (
          <EmptyState
            icon={Wallet}
            title={`${semester.name} chưa có đơn giá tín chỉ`}
            description="Đặt “Đơn giá 1 tín chỉ” ở trang Học kỳ để sinh viên thấy học phí tạm tính và để theo dõi công nợ."
            action={<Button variant="outline" render={<Link href="/quan-tri/hoc-ky" />}>Đến trang Học kỳ</Button>}
          />
        ) : (
          <>
            <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label={`Tổng học kỳ ${semester.code}`}>
              <Tile label="Phải thu" value={summary.due} hint={`${summary.students.total} sinh viên · ${formatVnd(semester.tuitionPerCredit ?? 0)}/TC`} />
              <Tile label="Đã thu" value={summary.paid} hint={summary.refunded ? `Đã hoàn ${formatVnd(summary.refunded)}` : "Chưa có kênh thu trực tuyến"} />
              <Tile label="Còn nợ" value={summary.owing} hint={`${summary.students.owing} sinh viên`} strong />
              <Tile label="Thừa (chờ hoàn)" value={summary.credit} hint={`${summary.students.credit} sinh viên`} />
            </dl>
            {semester.tuitionDueAt && (
              <p className="text-sm text-muted-foreground">Hạn nộp: {formatDateVN(new Date(semester.tuitionDueAt))} (hết ngày, giờ Việt Nam).</p>
            )}

            <nav aria-label="Lọc theo tình trạng học phí" className="flex flex-wrap gap-2">
              {FILTERS.map((f) => {
                const active = f.loc === query.loc;
                return (
                  <Link
                    key={f.loc}
                    href={href({ hk, q: query.q || undefined, loc: f.loc === "tat-ca" ? undefined : f.loc })}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                      active ? "border-primary bg-primary-subtle text-primary" : "bg-card text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {f.label}
                    <span className="tabular-nums opacity-80">{f.count ? summary.students[f.count] : summary.students.total}</span>
                  </Link>
                );
              })}
            </nav>

            {data.total === 0 ? (
              query.q ? (
                <EmptyState
                  icon={SearchX}
                  title={`Không tìm thấy sinh viên cho “${query.q}”`}
                  description={`Trong học kỳ ${semester.code}.`}
                  action={<Button variant="outline" render={<Link href={href({ hk, loc: query.loc === "tat-ca" ? undefined : query.loc })} />}>Xóa tìm kiếm</Button>}
                />
              ) : (
                <EmptyState icon={Wallet} title="Không có sinh viên nào trong mục này" description={`Học kỳ ${semester.code}.`} />
              )
            ) : (
              <div className="space-y-4">
                <div className="overflow-hidden rounded-2xl border bg-card shadow-xs">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-32">Mã SV</TableHead>
                        <TableHead>Họ tên</TableHead>
                        <TableHead className="hidden w-28 md:table-cell">Khóa · ngành</TableHead>
                        <TableHead className="hidden w-14 text-center sm:table-cell">TC</TableHead>
                        <TableHead className="hidden w-36 text-right lg:table-cell">Phải thu</TableHead>
                        <TableHead className="hidden w-32 text-right lg:table-cell">Đã thu</TableHead>
                        <TableHead className="w-36 text-right">Còn phải nộp</TableHead>
                        <TableHead className="hidden w-32 sm:table-cell">Tình trạng</TableHead>
                        <TableHead className="w-40 text-right">
                          <span className="sr-only">Thao tác</span>
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.items.map((r) => (
                        <TableRow key={r.studentCode}>
                          <TableCell className="font-mono text-sm">{r.studentCode}</TableCell>
                          {/* min-w-32: điện thoại không bóp họ tên còn 1 chữ/dòng (rà 02/12) — bảng cuộn ngang trong khung */}
                          <TableCell className="min-w-32 whitespace-normal">{r.fullName}</TableCell>
                          <TableCell className="hidden text-sm text-muted-foreground md:table-cell">
                            {r.cohort ?? "—"} · {r.majorCode || "—"}
                          </TableCell>
                          <TableCell className="hidden text-center tabular-nums sm:table-cell">{r.credits}</TableCell>
                          <TableCell className="hidden text-right tabular-nums lg:table-cell">{formatVnd(r.due)}</TableCell>
                          <TableCell className="hidden text-right tabular-nums lg:table-cell">{formatVnd(r.paid)}</TableCell>
                          <TableCell className="text-right font-medium tabular-nums">{formatVnd(r.balance)}</TableCell>
                          <TableCell className="hidden sm:table-cell">
                            <Badge className={STATUS_CLASS[r.status]}>{tuitionStatusLabel(r.status)}</Badge>
                            {r.review > 0 && <Badge className="mt-1 bg-warning-subtle text-warning">Cần đối soát</Badge>}
                          </TableCell>
                          <TableCell className="text-right">
                            {r.balance < 0 && (
                              <RefundDialog
                                target={{
                                  studentId: r.studentId,
                                  semesterId: hk,
                                  studentCode: r.studentCode,
                                  fullName: r.fullName,
                                  amount: -r.balance,
                                  paidRefs: r.paidRefs ?? [],
                                }}
                              />
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
                <Pagination page={data.page} pageCount={data.pageCount} total={data.total} pageSize={TUITION_PAGE_SIZE} params={keep} />
              </div>
            )}
          </>
        )}
      </div>
    </PageTransition>
  );
}

function Tile({ label, value, hint, strong }: { label: string; value: number; hint?: string; strong?: boolean }) {
  return (
    <div className={cn("rounded-2xl border bg-surface p-4", strong && "border-primary bg-primary-subtle")}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn("mt-1 text-xl font-bold tabular-nums", strong && "text-primary")}>{formatVnd(value)}</dd>
      {hint && <dd className="text-xs text-muted-foreground">{hint}</dd>}
    </div>
  );
}
