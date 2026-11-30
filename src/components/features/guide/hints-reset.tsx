"use client";

import { RotateCcw } from "lucide-react";
import { useState } from "react";
import { readConsent, useConsent } from "@/components/features/consent/consent-store";
import { CookieSettingsButton } from "@/components/features/consent/cookie-settings-button";
import { Button } from "@/components/ui/button";
import { DEFAULT_HINTS_STATE, HINTS_KEY, serializeHints } from "@/lib/guide/hints-storage";
import { prefsAllowed } from "@/lib/privacy/consent";

/**
 * "Bật lại gợi ý" trên `/huong-dan` (T8.04) — ghi trạng thái mặc định (chưa xem màn nào, đang bật) vào localStorage.
 * T9.03: `ntt.hints` thuộc nhóm "Ghi nhớ tùy chọn" → chưa được phép thì giải thích + nút "Cài đặt cookie" thay cho nút bật lại.
 * (HTML máy chủ — chưa đọc được đồng ý — vẫn là nút như trước.)
 */
export function HintsReset() {
  const consent = useConsent();
  const [result, setResult] = useState<"ok" | "fail" | null>(null);
  if (consent !== "unknown" && !prefsAllowed(consent)) {
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <p className="text-sm text-muted-foreground">
          Gợi ý lần đầu cần quyền “Ghi nhớ tùy chọn” để nhớ những màn bạn đã xem.
        </p>
        <CookieSettingsButton className="h-11" />
      </div>
    );
  }
  const reset = () => {
    // kiểm NGAY lúc ghi: nút còn hiện khi đồng ý "unknown" (HTML máy chủ) — bấm trước khi hydrate xong không được ghi
    if (!prefsAllowed(readConsent())) return;
    try {
      window.localStorage.setItem(HINTS_KEY, serializeHints(DEFAULT_HINTS_STATE));
      setResult("ok");
    } catch {
      setResult("fail");
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <Button variant="outline" className="h-11" onClick={reset}>
        <RotateCcw aria-hidden="true" />
        Bật lại gợi ý
      </Button>
      <p role="status" className="text-sm text-muted-foreground">
        {result === "ok" && "Đã bật lại gợi ý — sẽ hiện khi bạn mở các màn chính lần tới."}
        {result === "fail" && "Trình duyệt đang chặn lưu dữ liệu nên không bật lại được gợi ý."}
      </p>
    </div>
  );
}
