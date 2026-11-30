import { Receipt } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/features/shell/page-header";
import { PageTransition } from "@/components/features/shell/page-transition";
import { FakeGatewayButtons } from "@/components/features/tuition/fake-gateway";
import { FAKE_BANNER } from "@/components/features/tuition/pay-panel";
import { requirePageUser } from "@/lib/auth-guard";
import { formatVnd } from "@/lib/tuition";
import { getFakeOrder } from "@/server/services/payment.service";
import { txnRefSchema } from "@/validations/payment";

export const metadata: Metadata = { title: "Cổng thanh toán giả lập" };

/**
 * CỔNG THANH TOÁN GIẢ LẬP (Gđ 14, P3 — chỉ chế độ `PAYMENT_PROVIDER=fake`: E2E, quay video). Backend trả 404 khi chế độ khác /
 * lệnh không phải của SV đang đăng nhập → `notFound()`.
 */
export default async function FakeGatewayPage({ searchParams }: PageProps<"/sinh-vien/hoc-phi/cong-gia-lap">) {
  await requirePageUser("student"); // BẮT BUỘC dòng đầu (CLAUDE.md mục 5)
  const ref = txnRefSchema.safeParse((await searchParams).ref);
  const order = ref.success ? await getFakeOrder(ref.data) : null;
  if (!order) notFound();
  return (
    <PageTransition>
      <div className="mx-auto w-full max-w-2xl space-y-6 p-4 sm:p-6">
        <PageHeader icon={Receipt} title="Cổng thanh toán giả lập" description="Chỉ dùng khi kiểm thử — không có ngân hàng, không có thẻ." />
        <p role="note" className="rounded-lg border border-warning/40 bg-warning-subtle px-3 py-2 text-sm text-warning">
          {FAKE_BANNER}
        </p>
        <dl className="grid gap-2 rounded-2xl border bg-surface p-4 text-sm sm:grid-cols-[auto_1fr]">
          <dt className="text-muted-foreground">Mã giao dịch</dt>
          <dd className="font-mono">{order.txnRef}</dd>
          <dt className="text-muted-foreground">Số tiền</dt>
          <dd className="text-lg font-semibold tabular-nums">{formatVnd(order.amount)}</dd>
          <dt className="text-muted-foreground">Nội dung</dt>
          <dd>{order.orderInfo}</dd>
        </dl>
        <FakeGatewayButtons txnRef={order.txnRef} />
      </div>
    </PageTransition>
  );
}
