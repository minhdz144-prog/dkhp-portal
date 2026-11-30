"use client";

import { ChevronDown, CircleHelp, Cookie, LogOut, UserRound } from "lucide-react";
import Link from "next/link";
import { useRef, useTransition } from "react";
import { assistantStore } from "@/components/features/assistant/assistant-store";
import { openCookieSettings } from "@/components/features/consent/consent-store";
import { guideHrefForRole } from "@/lib/guide/links";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ROLE_HOME, ROLE_LABEL, type Role } from "@/lib/roles";
import { signOutAction } from "@/server/actions/auth";

/** Chữ viết tắt cho avatar: 2 chữ cái đầu của tên (tên riêng + họ), ví dụ "Nguyễn Văn An" → "AN". */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const last = parts[parts.length - 1][0];
  const first = parts.length > 1 ? parts[0][0] : "";
  return (last + first).toUpperCase();
}

/** Menu người dùng ở thanh trên: tên, vai trò, tài khoản, hướng dẫn sử dụng (T8.02), cài đặt cookie (T9.03), đăng xuất. */
export function UserMenu({ name, username, role }: { name: string; username: string; role: Role }) {
  const [pending, startTransition] = useTransition();
  const triggerRef = useRef<HTMLButtonElement>(null);
  // Mở "Cài đặt cookie" từ menu: menu đóng KHÔNG trả focus về nút mở menu (sẽ giành focus với hộp thoại vừa mở)
  const toSettings = useRef(false);
  const menuFinalFocus = () => {
    if (!toSettings.current) return true;
    toSettings.current = false;
    return false;
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        ref={triggerRef}
        className="flex items-center gap-2.5 rounded-lg py-1 pr-2 pl-1 transition-colors hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-label={`Tài khoản: ${name}`}
      >
        <span className="flex size-9 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground" aria-hidden="true">
          {initials(name)}
        </span>
        <span className="hidden text-left leading-tight sm:block">
          <span className="block max-w-40 truncate text-sm font-medium">{name}</span>
          <span className="block text-xs text-muted-foreground">{ROLE_LABEL[role]}</span>
        </span>
        <ChevronDown className="hidden size-4 text-muted-foreground sm:block" aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60" finalFocus={menuFinalFocus}>
        <DropdownMenuGroup>
          <DropdownMenuLabel className="px-2.5 py-2">
            <span className="block truncate text-sm font-medium text-foreground">{name}</span>
            <span className="block font-mono text-xs tabular-nums">{username}</span>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        {role !== "admin" && (
          <DropdownMenuItem className="h-9 px-2.5" render={<Link href={`${ROLE_HOME[role]}/tai-khoan`} />}>
            <UserRound aria-hidden="true" />
            Tài khoản
          </DropdownMenuItem>
        )}
        {/* T8.02: mở đúng mục của vai trò trên trang hướng dẫn công khai */}
        <DropdownMenuItem className="h-9 px-2.5" render={<Link href={guideHrefForRole(role)} />}>
          <CircleHelp aria-hidden="true" />
          Hướng dẫn sử dụng
        </DropdownMenuItem>
        {/* T9.03: mở lại lựa chọn cookie; đóng hộp thoại → focus về nút mở menu (mục menu đã biến mất) */}
        <DropdownMenuItem
          className="h-9 px-2.5"
          onClick={() => {
            toSettings.current = true;
            openCookieSettings(triggerRef.current);
          }}
        >
          <Cookie aria-hidden="true" />
          Cài đặt cookie
        </DropdownMenuItem>
        <DropdownMenuItem
          className="h-9 px-2.5"
          variant="destructive"
          disabled={pending}
          onClick={() => {
            // Gđ 10 (red team #2): đăng xuất = chuyển trang MỀM, store JS còn nguyên → xóa Trợ lý AI TRƯỚC (máy dùng chung)
            assistantStore.reset();
            startTransition(() => signOutAction());
          }}
        >
          <LogOut aria-hidden="true" />
          {pending ? "Đang đăng xuất…" : "Đăng xuất"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
