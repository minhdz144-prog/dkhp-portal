"use client";

import Link from "next/link";
import { useId, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { prefsAllowed } from "@/lib/privacy/consent";
import { lastFocusBeforeSettings, readConsent, setConsent, useConsent, useCookieSettingsOpen } from "./consent-store";
import { isFocusable, visibleMain } from "./focus";

/**
 * HỘP THOẠI "CÀI ĐẶT COOKIE" (T9.03) — mở từ banner ("Tùy chỉnh"), chân trang, menu người dùng, trang /quyen-rieng-tu.
 * - "Thiết yếu": luôn bật (công tắc bật + vô hiệu, có giải thích).
 * - "Ghi nhớ tùy chọn": = trạng thái hiện tại; CHƯA QUYẾT → TẮT (không tick sẵn). Tắt + Lưu → xóa `ntt.theme`, `ntt.hints` ngay.
 * - Đóng → focus về chỗ đã mở hộp thoại; chỗ đó đã biến mất (nút "Tùy chỉnh" của banner, mục menu) → về `<main>` đang hiện.
 */
export function CookieSettingsDialog() {
  const [open, setOpen] = useCookieSettingsOpen();
  const consent = useConsent();
  const [draft, setDraft] = useState<boolean | null>(null);
  const prefs = draft ?? prefsAllowed(consent);
  const essentialId = useId();
  const prefsId = useId();
  const essentialDescId = useId();
  const prefsDescId = useId();
  const prefsRef = useRef<HTMLElement>(null); // focus ban đầu: công tắc duy nhất đổi được

  const close = () => {
    setDraft(null);
    setOpen(false);
  };
  const save = () => {
    setConsent(prefs);
    close();
    toast.success("Đã lưu lựa chọn cookie");
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? setOpen(true) : close())}>
      <DialogContent
        className="sm:max-w-lg"
        initialFocus={prefsRef}
        finalFocus={() => {
          const previous = lastFocusBeforeSettings();
          // Mở từ banner mà đã quyết → banner bị gỡ CÙNG lần render với lúc đóng hộp thoại (nút có thể vẫn còn trong DOM
          // lúc này) → không trả về đó
          const fromGoneBanner = previous?.closest("[data-cookie-banner]") && readConsent() !== null;
          if (isFocusable(previous) && !fromGoneBanner) return previous;
          // `<main tabIndex={-1}>` không "tabbable" → Base UI sẽ focus phần tử tabbable ĐẦU TIÊN bên trong (đo bằng E2E) →
          // tự focus main rồi báo Base UI không làm gì
          const main = visibleMain();
          if (!main) return true;
          main.focus({ preventScroll: true });
          return false;
        }}
      >
        <DialogHeader>
          <DialogTitle>Cài đặt cookie</DialogTitle>
          <DialogDescription>
            Lựa chọn áp dụng cho trình duyệt này. Chi tiết từng cookie:{" "}
            {/* đóng hộp thoại khi rời trang — trạng thái mở là store cấp module, không tự đóng khi chuyển trang (review) */}
            <Link href="/quyen-rieng-tu" onClick={close}>
              Quyền riêng tư &amp; cookie
            </Link>
            .
          </DialogDescription>
        </DialogHeader>

        <div className="divide-y rounded-lg border">
          <div className="flex items-start gap-4 p-3">
            <div className="min-w-0 flex-1">
              <p id={essentialId} className="font-medium">
                Thiết yếu — luôn bật
              </p>
              <p id={essentialDescId} className="mt-0.5 text-muted-foreground">
                Giữ bạn đăng nhập và nhớ lựa chọn này. Không tắt được vì thiếu chúng cổng không hoạt động.
              </p>
            </div>
            <Switch checked disabled aria-labelledby={essentialId} aria-describedby={essentialDescId} className="mt-0.5" />
          </div>
          <label className="flex cursor-pointer items-start gap-4 p-3">
            <span className="min-w-0 flex-1">
              <span id={prefsId} className="block font-medium">
                Ghi nhớ tùy chọn
              </span>
              <span id={prefsDescId} className="mt-0.5 block text-muted-foreground">
                Nhớ giao diện sáng/tối và các gợi ý lần đầu bạn đã xem. Tắt: vẫn đổi được sáng/tối khi đang dùng nhưng tải lại
                sẽ theo hệ điều hành; gợi ý lần đầu không hiện.
              </span>
            </span>
            <Switch
              ref={prefsRef}
              checked={prefs}
              onCheckedChange={(checked) => setDraft(checked)}
              aria-labelledby={prefsId}
              aria-describedby={prefsDescId}
              className="mt-0.5"
            />
          </label>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={close}>
            Hủy
          </Button>
          <Button onClick={save}>Lưu lựa chọn</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
