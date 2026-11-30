import Link from "next/link";
import { cn } from "@/lib/utils";

/**
 * Logo chữ "Ntt.site" (T7.07; trước là "Lộ Trình") — biểu tượng là một con đường nối các mốc (học kỳ) tới đích.
 * KHÔNG dùng logo chính thức của trường (xem docs/DESIGN.md mục 1).
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn("size-8 shrink-0", className)}>
      <rect width="32" height="32" rx="9" className="fill-primary" />
      <path
        d="M9 23c0-4 3-5 7-5s7-1 7-5-3-5-7-5"
        fill="none"
        strokeWidth="2.5"
        strokeLinecap="round"
        className="stroke-primary-foreground"
      />
      <circle cx="9" cy="23" r="2.5" className="fill-coral" />
      <circle cx="16" cy="8" r="2.5" className="fill-primary-foreground" />
    </svg>
  );
}

export function Logo({
  className,
  withTagline = false,
  href = "/",
  tone = "default",
}: {
  className?: string;
  withTagline?: boolean;
  href?: string;
  /** `inverse` = chữ sáng trên nền tối (sidebar v4) */
  tone?: "default" | "inverse";
}) {
  return (
    <Link
      href={href}
      className={cn("inline-flex items-center gap-2.5 rounded-lg", className)}
      aria-label="Ntt.site — về trang chủ"
    >
      <LogoMark />
      <span className="flex flex-col leading-none">
        <span className={cn("text-xl font-semibold tracking-tight", tone === "inverse" ? "text-sidebar-foreground" : "text-foreground")}>Ntt.site</span>
        {withTagline && (
          <span data-slot="logo-tagline" className="mt-1 text-xs text-muted-foreground">dành cho Trường ĐH Nguyễn Tất Thành</span>
        )}
      </span>
    </Link>
  );
}
