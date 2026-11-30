import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateVN } from "@/lib/datetime";
import { formatVnd, tuitionDueText, tuitionStatusLabel, type TuitionStatus } from "@/lib/tuition";
import { cn } from "@/lib/utils";
import type { MyTuition } from "@/server/services/tuition.service";

export const OFFICIAL_TUITION_NOTICE = "/thong-bao/hoc-phi";

const STATUS_CLASS: Record<TuitionStatus, string> = {
  owing: "bg-warning-subtle text-warning",
  settled: "bg-success-subtle text-success",
  credit: "bg-info-subtle text-info",
};

const DUE_CLASS = { normal: "text-muted-foreground", warn: "text-warning", danger: "text-destructive" } as const;

/**
 * PHIẾU BÁO HỌC PHÍ (tạm tính) — Gđ 14, P2. Server Component thuần: số liệu TÍNH ở máy chủ (tín chỉ lúc đăng ký × đơn giá
 * học kỳ). Bản in: khung trang ẩn, thêm dòng ngày in + câu tham khảo.
 */
export function TuitionStatement({ data }: { data: MyTuition & { semester: NonNullable<MyTuition["semester"]> } }) {
  const { semester, ledger, items } = data;
  const price = semester.tuitionPerCredit ?? 0;
  const due = tuitionDueText(semester.tuitionDueAt, data.serverNow, ledger.balance);
  return (
    <div className="space-y-6">
      <section aria-labelledby="phieu-bao" className="overflow-hidden rounded-2xl border bg-surface shadow-xs print:border-0 print:shadow-none">
        <header className="flex flex-wrap items-start justify-between gap-3 border-b bg-gradient-to-r from-primary-subtle to-surface px-4 py-4 sm:px-5 print:bg-none">
          <div className="space-y-0.5">
            <h2 id="phieu-bao" className="text-lg font-semibold">
              Phiếu báo học phí (tạm tính)
            </h2>
            <p className="text-sm text-muted-foreground">
              {semester.name} · đơn giá {formatVnd(price)}/tín chỉ
            </p>
          </div>
          <div className="flex flex-col items-end gap-1 text-right">
            <Badge className={STATUS_CLASS[ledger.status]}>{ledger.balance === 0 ? "Không còn phải nộp" : tuitionStatusLabel(ledger.status)}</Badge>
            {due && <p className={cn("text-xs font-medium", DUE_CLASS[due.tone])}>{due.text}</p>}
          </div>
        </header>

        {items.length > 0 && (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-28">Mã HP</TableHead>
                  <TableHead>Học phần</TableHead>
                  <TableHead className="hidden w-32 sm:table-cell">Lớp</TableHead>
                  <TableHead className="w-14 text-center">TC</TableHead>
                  <TableHead className="w-36 text-right">Thành tiền</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((i) => (
                  <TableRow key={`${i.courseCode}-${i.sectionCode}`}>
                    <TableCell className="font-mono text-sm">{i.courseCode}</TableCell>
                    <TableCell className="whitespace-normal">
                      {i.courseName}
                      <span className="block font-mono text-xs text-muted-foreground sm:hidden">{i.sectionCode}</span>
                    </TableCell>
                    <TableCell className="hidden font-mono text-sm sm:table-cell">{i.sectionCode}</TableCell>
                    <TableCell className="text-center tabular-nums">{i.credits}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatVnd(i.amount)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell colSpan={2} className="font-medium sm:hidden">
                    Tổng
                  </TableCell>
                  <TableCell colSpan={3} className="hidden font-medium sm:table-cell">
                    Tổng
                  </TableCell>
                  <TableCell className="text-center font-medium tabular-nums">{ledger.credits}</TableCell>
                  <TableCell className="text-right font-semibold tabular-nums">{formatVnd(ledger.due)}</TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          </div>
        )}
      </section>

      <dl className="grid gap-3 sm:grid-cols-3" aria-label="Tóm tắt học phí">
        <Money label="Phải thu" value={ledger.due} />
        <Money label="Đã thu" value={ledger.paid} hint={ledger.refunded ? `Đã hoàn ${formatVnd(ledger.refunded)}` : undefined} />
        <Money
          label={ledger.balance < 0 ? "Nộp thừa (chờ hoàn)" : "Còn phải nộp"}
          value={Math.abs(ledger.balance)}
          strong
        />
      </dl>

      <p className="text-sm text-muted-foreground">
        Số liệu tạm tính để tham khảo, theo các lớp bạn đang đăng ký. Mức thu chính thức theo thông báo học phí của Nhà trường.{" "}
        <Link href={OFFICIAL_TUITION_NOTICE} className="font-medium text-primary underline-offset-4 hover:underline print:hidden">
          Xem thông báo học phí
        </Link>
      </p>
      <p className="hidden text-xs text-muted-foreground print:block">In ngày {formatDateVN(new Date(data.serverNow))} từ Ntt.site — số liệu tạm tính, chỉ để tham khảo.</p>
    </div>
  );
}

function Money({ label, value, hint, strong }: { label: string; value: number; hint?: string; strong?: boolean }) {
  return (
    <div className={cn("rounded-2xl border bg-surface p-4 shadow-xs print:shadow-none", strong && "border-primary bg-primary-subtle")}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn("mt-1 text-2xl font-bold tabular-nums", strong && "text-primary")}>{formatVnd(value)}</dd>
      {hint && <dd className="text-xs text-muted-foreground">{hint}</dd>}
    </div>
  );
}
