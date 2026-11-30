import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTimeVN } from "@/lib/datetime";
import { formatVnd, PAYMENT_STATUS_LABEL } from "@/lib/tuition";
import type { MyTuition } from "@/server/services/tuition.service";

const STATUS_CLASS = {
  pending: "bg-info-subtle text-info",
  paid: "bg-success-subtle text-success",
  failed: "bg-surface-muted text-muted-foreground",
  expired: "bg-surface-muted text-muted-foreground",
  review: "bg-warning-subtle text-warning",
} as const;

/** LỊCH SỬ GIAO DỊCH học phí (Gđ 14, P3) — lệnh thanh toán (5 trạng thái) + lần PĐT đã hoàn tay. Server Component thuần. */
export function PaymentHistory({ payments, refunds }: Pick<MyTuition, "payments" | "refunds">) {
  if (payments.length === 0 && refunds.length === 0) return null;
  return (
    <section aria-labelledby="lich-su-giao-dich" className="space-y-3">
      <h2 id="lich-su-giao-dich" className="font-semibold">
        Lịch sử giao dịch
      </h2>
      <div className="overflow-x-auto rounded-2xl border bg-surface">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Mã giao dịch</TableHead>
              <TableHead className="hidden sm:table-cell">Thời điểm</TableHead>
              <TableHead className="text-right">Số tiền</TableHead>
              <TableHead className="w-36">Trạng thái</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {payments.map((p) => (
              <TableRow key={p.txnRef}>
                <TableCell className="font-mono text-sm">{p.txnRef}</TableCell>
                <TableCell className="hidden text-sm tabular-nums sm:table-cell">{formatDateTimeVN(new Date(p.paidAt ?? p.createdAt))}</TableCell>
                <TableCell className="text-right tabular-nums">{formatVnd(p.amount)}</TableCell>
                <TableCell>
                  <Badge className={STATUS_CLASS[p.status]}>{PAYMENT_STATUS_LABEL[p.status]}</Badge>
                  {p.late && <span className="block text-xs text-muted-foreground">ghi nhận muộn</span>}
                </TableCell>
              </TableRow>
            ))}
            {refunds.map((r) => (
              <TableRow key={`hoan-${r.at}`}>
                <TableCell className="text-sm">
                  Phòng Đào tạo đã hoàn
                  {r.note && <span className="block text-xs text-muted-foreground">{r.note}</span>}
                </TableCell>
                <TableCell className="hidden text-sm tabular-nums sm:table-cell">{formatDateTimeVN(new Date(r.at))}</TableCell>
                <TableCell className="text-right tabular-nums">{formatVnd(r.amount)}</TableCell>
                <TableCell>
                  <Badge className="bg-primary-subtle text-primary">Đã hoàn</Badge>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}
