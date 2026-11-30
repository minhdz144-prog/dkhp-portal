"use client";

import { RefreshCcw } from "lucide-react";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { ReconcileResult } from "@/server/services/class-section.service";
import type { ServiceResult } from "@/types/result";

/**
 * Nút "Đồng bộ sĩ số" (T3.07) — sĩ số được giữ chỗ nguyên tử trước transaction; nếu máy chủ gặp sự cố đúng
 * giữa lúc giữ và trả chỗ, lớp có thể thừa 1 chỗ (không bao giờ vượt sĩ số). Nút này đưa sĩ số về đúng số đăng ký.
 * Server Action truyền qua prop (giống ConfirmDeleteButton).
 */
export function ReconcileSeatsButton({
  action,
  semesterId,
}: {
  action: (semesterId: string) => Promise<ServiceResult<ReconcileResult>>;
  semesterId: string;
}) {
  const [pending, startTransition] = useTransition();

  const run = () =>
    startTransition(async () => {
      const result = await action(semesterId);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      const { checked, fixed, skippedBusy } = result.data;
      const busy = skippedBusy > 0 ? ` ${skippedBusy} lớp đang có người đăng ký — thử lại sau 5 phút.` : "";
      if (fixed.length === 0) toast.success(`Đã kiểm tra ${checked} lớp: sĩ số đều khớp.${busy}`);
      else toast.success(`Đã sửa ${fixed.length}/${checked} lớp: ${fixed.map((f) => `${f.code} ${f.before}→${f.after}`).join(", ")}.${busy}`);
    });

  return (
    <Button variant="outline" onClick={run} disabled={pending} title="Đưa sĩ số về đúng số sinh viên đã đăng ký">
      <RefreshCcw aria-hidden="true" className={pending ? "animate-spin" : undefined} />
      {pending ? "Đang đồng bộ…" : "Đồng bộ sĩ số"}
    </Button>
  );
}
