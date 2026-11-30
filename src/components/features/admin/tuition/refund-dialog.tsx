"use client";

import { Undo2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { FormError, FormField } from "@/components/features/admin/form-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { formatVnd } from "@/lib/tuition";
import { markTuitionRefundAction } from "@/server/actions/tuition";

export type RefundTarget = {
  studentId: string;
  semesterId: string;
  studentCode: string;
  fullName: string;
  /** phần thừa PĐT đang xem (đối chiếu ở máy chủ — đổi → "tải lại") */
  amount: number;
  paidRefs: { txnRef: string; transactionNo: string }[];
};

/**
 * HỘP "ĐÁNH DẤU ĐÃ HOÀN" (Gđ 14, P3) — PĐT xác nhận ĐÃ hoàn tay phần thừa về ĐÚNG tài khoản/thẻ đã thanh toán (hiện mã GD
 * VNPay để đối chiếu). Bản thật phải dùng API hoàn tiền của VNPay (ngoài phạm vi — ghi trong ADR). Ghi chú gửi kèm thông báo SV.
 */
export function RefundDialog({ target }: { target: RefundTarget }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const submit = () =>
    startTransition(async () => {
      setError(null);
      const res = await markTuitionRefundAction({
        studentId: target.studentId,
        semesterId: target.semesterId,
        expectedAmount: target.amount,
        note,
      });
      if (!res.ok) {
        setError(res.error);
        if (res.code === "PREVIEW_STALE" || res.code === "NOTHING_TO_REFUND") router.refresh();
        return;
      }
      toast.success(`Đã ghi nhận hoàn ${formatVnd(res.data.amount)} cho SV ${target.studentCode}`);
      setOpen(false);
    });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setNote("");
          setConfirmed(false);
          setError(null);
        }
      }}
    >
      <DialogTrigger render={<Button variant="outline" size="sm" />}>
        <Undo2 aria-hidden="true" />
        Đánh dấu đã hoàn
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Đánh dấu đã hoàn học phí</DialogTitle>
          <DialogDescription>
            SV <span className="font-mono">{target.studentCode}</span> · {target.fullName} · nộp thừa{" "}
            <strong className="text-foreground">{formatVnd(target.amount)}</strong>
          </DialogDescription>
        </DialogHeader>
        {target.paidRefs.length > 0 && (
          <div className="space-y-1 text-sm">
            <p className="font-medium">Giao dịch đã thanh toán (hoàn về đúng nguồn này):</p>
            <ul className="space-y-0.5 text-muted-foreground">
              {target.paidRefs.map((r) => (
                <li key={r.txnRef}>
                  <span className="font-mono">{r.txnRef}</span>
                  {r.transactionNo && <> · mã GD VNPay <span className="font-mono">{r.transactionNo}</span></>}
                </li>
              ))}
            </ul>
          </div>
        )}
        <FormField label="Ghi chú (gửi kèm thông báo cho SV)" htmlFor="refund-note" hint="Tối đa 200 ký tự, một dòng.">
          <Input id="refund-note" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="Đã chuyển khoản hoàn ngày …" />
        </FormField>
        <label className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 text-sm hover:bg-surface-muted">
          <input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
          <span>
            Tôi đã hoàn {formatVnd(target.amount)} cho SV {target.studentCode} về đúng nguồn đã thanh toán.
          </span>
        </label>
        <FormError message={error ?? undefined} />
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Hủy</DialogClose>
          <Button disabled={!confirmed || pending} onClick={submit}>
            {pending ? "Đang ghi…" : "Xác nhận đã hoàn"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
