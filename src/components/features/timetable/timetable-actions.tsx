"use client";

import { CalendarPlus, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * Thanh công cụ TKB (T4.05): tải lịch .ics (Google Calendar, Outlook, lịch điện thoại) + in.
 * Khi in, khung trang (sidebar, thanh trên, menu dưới) ẩn bằng `print:hidden`; lưới tuần luôn hiện.
 */
export function TimetableActions({ icsHref, icsFileLabel }: { icsHref: string; icsFileLabel: string }) {
  return (
    <div className="flex flex-wrap gap-2 print:hidden">
      <Button variant="outline" data-guide="tkb.ics" render={<a href={icsHref} download />}>
        <CalendarPlus aria-hidden="true" />
        Thêm vào lịch (.ics)
        <span className="sr-only">— tải tệp {icsFileLabel}</span>
      </Button>
      <Button variant="outline" onClick={() => window.print()}>
        <Printer aria-hidden="true" />
        In TKB
      </Button>
    </div>
  );
}
