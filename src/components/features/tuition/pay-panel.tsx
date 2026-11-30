"use client";

import { CircleAlert, CreditCard, FlaskConical, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { formatDateTimeVN } from "@/lib/datetime";
import { isAllowedPayUrl } from "@/lib/payment/pay-url";
import { formatVnd } from "@/lib/tuition";
import { createPaymentAction, syncPaymentAction } from "@/server/actions/payment";
import type { TuitionPaymentState } from "@/server/services/tuition.service";

export const SANDBOX_BANNER = "Môi trường thử nghiệm VNPay — chỉ dùng thẻ thử, không trừ tiền thật";
export const FAKE_BANNER = "Cổng thanh toán giả lập (kiểm thử)";
const OFFICIAL_NOTICE = "/thong-bao/hoc-phi";

/** Dải thông báo môi trường thanh toán (câu `vnpay` Minh duyệt nguyên văn 29/11 — ngoại lệ có chủ đích với "như sản phẩm thật"). */
export function PaymentModeBanner({ mode }: { mode: TuitionPaymentState["mode"] }) {
  if (mode === "off") return null;
  return (
    <p role="note" className="flex items-center gap-2 rounded-lg border border-warning/40 bg-warning-subtle px-3 py-2 text-sm text-warning print:hidden">
      <FlaskConical className="size-4 shrink-0" aria-hidden="true" />
      {mode === "vnpay" ? SANDBOX_BANNER : FAKE_BANNER}
    </p>
  );
}

function go(url: string): boolean {
  if (!isAllowedPayUrl(url)) return false;
  window.location.assign(url);
  return true;
}

/**
 * KHỐI THANH TOÁN của trang Học phí (Gđ 14, P3). Số tiền của lệnh do MÁY CHỦ tính (số ở đây chỉ để đối chiếu).
 * - Có lệnh chờ: thẻ "Đang chờ thanh toán" + "Tiếp tục thanh toán" (chỉ khi cùng số dư, còn > 2′) + "Kiểm tra lại với VNPay";
 *   mở trang có lệnh chờ → hỏi lại 1 lần (POST — lệnh quá hạn rời trạng thái chờ ở đây, ADR 2).
 * - Có giao dịch đối soát: cảnh báo, KHÔNG có nút thanh toán.
 * - Còn nợ: nút chính "Thanh toán … qua VNPay" → hộp xác nhận → chuyển trang tới URL thuộc danh sách cho phép.
 */
export function PayPanel({
  semesterId,
  semesterName,
  balance,
  payment,
}: {
  semesterId: string;
  semesterName: string;
  balance: number;
  payment: TuitionPaymentState;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const synced = useRef(false);
  const order = payment.pending;

  useEffect(() => {
    if (!order || synced.current) return;
    synced.current = true;
    void syncPaymentAction(order.txnRef, null).then((res) => {
      if (res.ok && res.data.status !== "pending") router.refresh();
    });
  }, [order, router]);

  if (payment.mode === "off" && !order && !payment.review) return null;

  const pay = () =>
    startTransition(async () => {
      setError(null);
      const res = await createPaymentAction(semesterId, balance);
      if (!res.ok) {
        setError(res.error);
        if (res.code === "PREVIEW_STALE" || res.code === "NOTHING_TO_PAY" || res.code === "PENDING_EXISTS") router.refresh();
        return;
      }
      if (!go(res.data.payUrl)) setError("Địa chỉ thanh toán không hợp lệ — đã chặn chuyển trang.");
    });

  const recheck = () =>
    order &&
    startTransition(async () => {
      setError(null);
      const res = await syncPaymentAction(order.txnRef, null);
      if (!res.ok) return setError(res.error);
      setMessage(res.data.status === "pending" ? "VNPay chưa ghi nhận giao dịch này." : "Đã cập nhật trạng thái giao dịch.");
      router.refresh();
    });

  return (
    <section aria-labelledby="thanh-toan" className="space-y-3 print:hidden">
      <h2 id="thanh-toan" className="sr-only">
        Thanh toán trực tuyến
      </h2>
      <PaymentModeBanner mode={payment.mode} />
      {payment.review ? (
        <p role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-danger-subtle px-3 py-2 text-sm text-destructive">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          Có giao dịch đang đối soát với VNPay — liên hệ Phòng Đào tạo trước khi thanh toán tiếp.
        </p>
      ) : order ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-surface p-4" data-testid="lenh-cho">
          <div className="space-y-0.5">
            <p className="font-medium">Đang chờ thanh toán {formatVnd(order.amount)}</p>
            <p className="text-sm text-muted-foreground">
              Mã giao dịch <span className="font-mono">{order.txnRef}</span> · hết hạn {formatDateTimeVN(new Date(order.expiresAt))}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={pending} onClick={recheck}>
              <RefreshCw aria-hidden="true" />
              Kiểm tra lại với VNPay
            </Button>
            {order.resumable && (
              <Button disabled={pending} onClick={() => go(order.payUrl) || setError("Địa chỉ thanh toán không hợp lệ.")}>
                <CreditCard aria-hidden="true" />
                Tiếp tục thanh toán
              </Button>
            )}
          </div>
        </div>
      ) : balance > 0 && payment.mode !== "off" ? (
        <Dialog>
          <DialogTrigger render={<Button size="lg" className="h-auto min-h-11 w-full whitespace-normal py-2 sm:w-auto" />}>
            <CreditCard aria-hidden="true" />
            Thanh toán {formatVnd(balance)} qua VNPay
          </DialogTrigger>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Thanh toán học phí qua VNPay</DialogTitle>
              <DialogDescription>
                {semesterName} · số tiền <strong className="text-foreground">{formatVnd(balance)}</strong> (toàn bộ số còn phải nộp, máy chủ
                tính lại khi tạo lệnh).
              </DialogDescription>
            </DialogHeader>
            <PaymentModeBanner mode={payment.mode} />
            <p className="text-sm text-muted-foreground">
              Ntt.site không nhận và không lưu số thẻ của bạn. Mức thu chính thức theo{" "}
              <Link href={OFFICIAL_NOTICE} className="font-medium text-primary underline-offset-4 hover:underline">
                thông báo học phí của Nhà trường
              </Link>
              .
            </p>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Để sau</DialogClose>
              <Button disabled={pending} onClick={pay}>
                {pending ? "Đang tạo lệnh…" : "Tiếp tục tới VNPay"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
      {(error || message) && !(!order && balance > 0) && (
        <p role="status" className={error ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>
          {error ?? message}
        </p>
      )}
    </section>
  );
}
