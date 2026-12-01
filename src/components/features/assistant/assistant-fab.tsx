"use client";

import { Sparkles } from "lucide-react";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { useConsent } from "@/components/features/consent/consent-store";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import type { AssistantStatus } from "@/lib/assistant/types";
import { cn } from "@/lib/utils";
import { ChatPanel } from "./chat-panel";

const PAGE = "/sinh-vien/tro-ly";
const REGISTER = "/sinh-vien/dang-ky-hoc-phan";

/**
 * NÚT NỔI "Hỏi Trợ lý AI" (Gđ 10, P5) — mọi trang khu vực SV, NGOÀI `<main>` (không tính vào "1 nút chính"), mở MINI-CHAT
 * trong Sheet (phải trên máy tính, dưới trên điện thoại) dùng CHUNG store với trang Trợ lý (hỏi dở ở đây, mở trang thấy tiếp).
 *
 * Ẩn khi: banner cookie đang hiện (chưa quyết — `--consent-offset` luôn được BottomNav đặt nên không dùng để né, red team
 * #10) · đang ở chính trang Trợ lý · dưới `md` ở trang đăng ký (va thanh "Tổng tín chỉ" dính đáy). Từ `md` ở trang đăng ký,
 * thanh "Tổng tín chỉ" CHỪA khoảng phải (`md:pr-20`) cho nút này — Gđ 16 A1: trước đó nút nổi đè đúng nút chính "Đăng ký";
 * nâng nút nổi lên thì lại đè thanh khi cuộn hết trang (thanh hết dính) → chừa chỗ theo CHIỀU NGANG đúng ở mọi vị trí cuộn. Trạng thái (bật/đồng
 * ý/lượt) lấy bằng `GET /api/tro-ly` LÚC MỞ — không gọi API ở mỗi trang. Đổi trang → Sheet tự đóng (mở theo `pathname`).
 */
export function AssistantFab({ userId }: { userId: string }) {
  const pathname = usePathname();
  const consent = useConsent();
  const [openOn, setOpenOn] = useState<string | null>(null);
  const [side, setSide] = useState<"right" | "bottom">("right");
  const [status, setStatus] = useState<AssistantStatus | null | "loading" | "error">("loading");
  const open = openOn === pathname;

  if (consent === "unknown" || consent === null || pathname === PAGE || pathname.startsWith(`${PAGE}/`)) return null;

  const load = async () => {
    setStatus("loading");
    try {
      const res = await fetch("/api/tro-ly", { headers: { accept: "application/json" } });
      const body = (await res.json()) as { ok: boolean; data?: AssistantStatus };
      setStatus(res.ok && body.ok && body.data ? body.data : "error");
    } catch {
      setStatus("error");
    }
  };
  const close = () => setOpenOn(null);

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (next) {
          setSide(window.matchMedia("(min-width: 768px)").matches ? "right" : "bottom");
          setOpenOn(pathname);
          void load();
        } else close();
      }}
    >
      <SheetTrigger
        aria-label="Hỏi Trợ lý AI"
        data-assistant-fab
        style={{ viewTransitionName: "assistant-fab" }}
        className={cn(
          "fixed right-4 z-40 flex size-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg transition-transform hover:scale-105 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none motion-reduce:transition-none print:hidden",
          "bottom-[calc(4.5rem+env(safe-area-inset-bottom))] md:right-6 md:bottom-6",
          pathname === REGISTER && "max-md:hidden",
        )}
      >
        <Sparkles className="size-6" aria-hidden="true" />
      </SheetTrigger>
      <SheetContent
        side={side}
        className={cn("gap-3 p-4", side === "right" ? "w-full sm:max-w-md" : "h-[88dvh] rounded-t-2xl")}
      >
        <SheetHeader className="p-0">
          <SheetTitle>Trợ lý AI</SheetTitle>
          <SheetDescription className="sr-only">Hỏi đáp về học vụ của bạn. Trợ lý chỉ xem dữ liệu, không đăng ký hay hủy thay bạn.</SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1">
          {status === "loading" ? (
            <p className="text-sm text-muted-foreground" aria-busy="true">
              Đang mở Trợ lý…
            </p>
          ) : (
            <ChatPanel
              variant="widget"
              userId={userId}
              status={status === "error" ? null : status}
              onLater={close}
              onNavigate={close}
            />
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
