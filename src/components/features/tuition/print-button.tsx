"use client";

import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";

/** In phiếu báo học phí (Gđ 14) — khung trang ẩn khi in (`print:hidden` ở app-shell), chỉ còn phiếu. */
export function PrintButton({ label = "In phiếu báo" }: { label?: string }) {
  return (
    <Button variant="outline" className="print:hidden" onClick={() => window.print()}>
      <Printer aria-hidden="true" />
      {label}
    </Button>
  );
}
