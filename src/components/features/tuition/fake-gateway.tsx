"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { completeFakePaymentAction } from "@/server/actions/payment";

const OUTCOMES = [
  { value: "success", label: "Thành công", hint: "VNPay gọi IPN + đưa trình duyệt về" },
  { value: "success_no_ipn", label: "Thành công nhưng không gửi IPN", hint: "như máy dev: chỉ chuỗi trả về / truy vấn cứu được" },
  { value: "cancel", label: "Hủy giao dịch", hint: "mã 24" },
  { value: "insufficient", label: "Không đủ số dư", hint: "mã 51" },
] as const;

/** Nút kết quả của CỔNG GIẢ LẬP (chế độ `fake`) — máy chủ dựng chuỗi trả về ĐÃ KÝ (bí mật thử) như VNPay rồi chuyển trang. */
export function FakeGatewayButtons({ txnRef }: { txnRef: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const choose = (outcome: string) =>
    startTransition(async () => {
      setError(null);
      const res = await completeFakePaymentAction(txnRef, outcome);
      if (!res.ok) return setError(res.error);
      router.push(`/sinh-vien/hoc-phi/ket-qua?${res.data.returnQuery}`);
    });
  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-2">
        {OUTCOMES.map((o, i) => (
          <Button key={o.value} variant={i === 0 ? "default" : "outline"} disabled={pending} onClick={() => choose(o.value)} className="h-auto flex-col items-start py-2 text-left">
            <span>{o.label}</span>
            <span className="text-xs font-normal opacity-80">{o.hint}</span>
          </Button>
        ))}
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
