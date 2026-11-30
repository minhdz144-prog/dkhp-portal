"use client";

import { CircleCheck, CircleX, ShieldCheck } from "lucide-react";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { parseReceiptFile, verifyLottery, type Check, type ReceiptFile } from "@/lib/preference/verify";
import { cn } from "@/lib/utils";
import { loadVerificationAction } from "@/server/actions/preference";

/**
 * TỰ KIỂM BỐC THĂM 6 bước (Gđ 12) — chạy hoàn toàn ở trình duyệt (`crypto.subtle`). Tệp biên nhận đọc tại chỗ (`File.text()`),
 * KHÔNG tải lên máy chủ. Có tệp → kiểm theo thứ SV giữ (mạnh); không có → theo bản máy chủ (yếu hơn, ghi rõ).
 */
export function LotteryVerify({ periodId }: { periodId: string }) {
  const [file, setFile] = useState<ReceiptFile | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<{ source: "file" | "server"; checks: Check[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setOutcome(null);
    const f = e.target.files?.[0];
    if (!f) {
      setFile(null);
      setFileError(null);
      return;
    }
    const parsed = parseReceiptFile(await f.text());
    if ("error" in parsed) {
      setFile(null);
      setFileError(parsed.error);
    } else {
      setFile(parsed);
      setFileError(null);
    }
  };

  const run = () =>
    startTransition(async () => {
      setError(null);
      setOutcome(null);
      if (!globalThis.crypto?.subtle) {
        setError("Trình duyệt này không hỗ trợ tự kiểm (cần kết nối an toàn HTTPS).");
        return;
      }
      const res = await loadVerificationAction(periodId);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setOutcome(await verifyLottery(res.data, file));
    });

  const allOk = outcome?.checks.every((c) => c.ok) ?? false;

  return (
    <section aria-labelledby="tu-kiem" className="space-y-3 rounded-2xl border bg-surface p-4">
      <h2 id="tu-kiem" className="flex items-center gap-2 text-base font-semibold">
        <ShieldCheck className="size-5 text-primary" aria-hidden="true" /> Tự kiểm tra bốc thăm
      </h2>
      <p className="text-sm text-muted-foreground">
        Tính lại ngay trên máy bạn: biên nhận, mã cam kết, dấu vân tay danh sách, khóa bốc thăm và lượt của bạn. Chọn tệp biên nhận đã
        tải lúc nộp để kiểm chắc chắn nhất (tệp chỉ đọc trên máy bạn, không gửi đi).
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="space-y-1 text-sm">
          <span className="block font-medium">Tệp biên nhận (.json) — không bắt buộc</span>
          <input type="file" accept="application/json,.json" onChange={onFile} className="block text-sm" />
        </label>
        <Button type="button" onClick={run} disabled={pending}>
          {pending ? "Đang kiểm…" : "Kiểm tra bốc thăm"}
        </Button>
      </div>
      {fileError && (
        <p role="alert" className="text-sm text-destructive">
          {fileError}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {outcome && (
        <div className="space-y-3" aria-live="polite">
          <p className={cn("rounded-lg p-3 text-sm font-medium", allOk ? "bg-success-subtle text-success" : "bg-destructive/10 text-destructive")}>
            {allOk
              ? "Cả 6 bước đều khớp — bốc thăm diễn ra đúng như đã cam kết."
              : "Có bước KHÔNG khớp — hãy giữ tệp biên nhận và báo Phòng Đào tạo."}
          </p>
          <ol className="space-y-2">
            {outcome.checks.map((c) => (
              <li key={c.id} className="flex gap-2 text-sm">
                {c.ok ? (
                  <CircleCheck className="mt-0.5 size-4 shrink-0 text-success" aria-label="Khớp" />
                ) : (
                  <CircleX className="mt-0.5 size-4 shrink-0 text-destructive" aria-label="Không khớp" />
                )}
                <span>
                  <span className="font-medium">
                    {c.id}. {c.label}
                  </span>
                  <span className="block text-muted-foreground">{c.detail}</span>
                </span>
              </li>
            ))}
          </ol>
          <p className="text-xs text-muted-foreground">
            {outcome.source === "file"
              ? "Kiểm theo tệp biên nhận bạn giữ."
              : "Không có tệp: kiểm theo bản lưu trên máy chủ — yếu hơn, vì máy chủ có thể sửa cùng lúc cả nguyện vọng lẫn mã cam kết."}{" "}
            Giới hạn: không kiểm chữ ký BLS của số drand (hãy đối chiếu trên trang drand), và không phát hiện được người có quyền ghi thẳng
            vào cơ sở dữ liệu sửa đồng loạt mọi thứ trước khi công bố.
          </p>
        </div>
      )}
    </section>
  );
}
