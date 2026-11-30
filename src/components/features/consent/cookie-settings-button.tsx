"use client";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { openCookieSettings } from "./consent-store";

/**
 * Nút mở hộp "Cài đặt cookie" (T9.03) — dùng ở chân trang công khai, trang /quyen-rieng-tu, `/huong-dan` (khi gợi ý chưa
 * được phép). `variant="inline"` = chữ liên kết nhỏ (chân trang); còn lại = Button của hệ thiết kế.
 */
export function CookieSettingsButton({
  variant = "outline",
  className,
  children = "Cài đặt cookie",
}: {
  variant?: "inline" | "outline" | "secondary";
  className?: string;
  children?: React.ReactNode;
}) {
  if (variant === "inline") {
    return (
      <button
        type="button"
        onClick={(e) => openCookieSettings(e.currentTarget)}
        className={cn(
          "rounded-sm underline-offset-2 hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
          className,
        )}
      >
        {children}
      </button>
    );
  }
  return (
    <Button variant={variant} className={className} onClick={(e) => openCookieSettings(e.currentTarget)}>
      {children}
    </Button>
  );
}
