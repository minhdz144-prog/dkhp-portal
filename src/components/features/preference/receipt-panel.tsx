"use client";

import { Copy, Download } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { formatDateTimeVN } from "@/lib/datetime";
import { receiptFileOf } from "@/lib/preference/verify";

export type ReceiptInfo = { nonce: string; receipt: string; commitmentSeen: string; wishCanonical: string; updatedAt: string };

/**
 * Biên nhận của lần nộp gần nhất (Gđ 12): mã 12 ký tự + chép + TẢI TỆP .json. Tệp tạo NGAY ở trình duyệt (Blob) từ phản hồi
 * của máy chủ — không lưu vào trình duyệt. SV giữ tệp này để sau khi có kết quả TỰ KIỂM bốc thăm: tệp chứa mã cam kết SV
 * thấy lúc nộp → máy chủ không đổi được bí mật bốc thăm về sau mà không bị phát hiện.
 */
export function ReceiptPanel({ periodId, periodName, wish }: { periodId: string; periodName: string; wish: ReceiptInfo }) {
  const short = wish.receipt.slice(0, 12);

  const download = () => {
    const file = receiptFileOf({
      periodId,
      periodName,
      commitmentSeen: wish.commitmentSeen,
      nonce: wish.nonce,
      wishCanonical: wish.wishCanonical,
      receipt: wish.receipt,
      savedAt: formatDateTimeVN(new Date(wish.updatedAt)),
    });
    const url = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `bien-nhan-nguyen-vong-${short}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(wish.receipt);
      toast.success("Đã chép mã biên nhận.");
    } catch {
      toast.error("Không chép được — hãy chọn mã và chép thủ công.");
    }
  };

  return (
    <section aria-labelledby="bien-nhan" className="space-y-2 rounded-2xl border bg-surface p-4">
      <h3 id="bien-nhan" className="text-sm font-semibold">
        Biên nhận nguyện vọng
      </h3>
      <p className="text-sm">
        Mã biên nhận{" "}
        <code className="rounded bg-muted px-1.5 py-0.5 font-mono" title={wish.receipt} aria-label={`Mã biên nhận ${short}`}>
          {short}
        </code>{" "}
        · lưu lúc {formatDateTimeVN(new Date(wish.updatedAt))}
      </p>
      <p className="text-xs text-muted-foreground">
        Hãy tải tệp biên nhận và giữ lại. Khi có kết quả, bạn dùng tệp này để tự kiểm tra bốc thăm: tệp ghi mã cam kết bạn thấy lúc
        nộp, nên máy chủ không thể đổi bí mật bốc thăm về sau mà không bị phát hiện.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" onClick={copy}>
          <Copy aria-hidden="true" /> Chép mã
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={download}>
          <Download aria-hidden="true" /> Tải biên nhận (.json)
        </Button>
      </div>
    </section>
  );
}
