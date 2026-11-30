"use client";

import Link from "next/link";
import { useEffect, useId, useRef } from "react";
import { Button } from "@/components/ui/button";
import { openCookieSettings, setConsent, useConsent } from "./consent-store";
import { focusMain } from "./focus";

/**
 * BANNER XIN PHÉP COOKIE (Giai đoạn 9, T9.03) — chỉ hiện khi CHƯA QUYẾT (sau hydrate; tắt JS → không có banner).
 *
 * Thực hành tốt (EDPB "dark pattern", plan.md): từ chối dễ như chấp nhận — 2 nút CÙNG kiểu; không tick sẵn; không modal,
 * không cướp focus; nằm NGOÀI `<main>` (không đụng luật "1 nút chính"). Chọn bằng bàn phím → focus về `<main>` đang hiện.
 * Vị trí: đáy màn hình, trên menu dưới của sinh viên (`--consent-offset` do `BottomNav` đặt); ghim khi chuyển trang
 * (`view-transition-name`, globals.css "Ghim khung").
 * Chừa chỗ (review T9.04, WCAG 2.4.11): trong lúc banner hiện, `<body>` có `padding-bottom` + `<html>` có
 * `scroll-padding-bottom` = chiều cao banner → cuộn hết trang vẫn thấy phần cuối; Tab tới phần tử ở đáy không bị banner che.
 */
export function CookieBanner() {
  const consent = useConsent();
  const titleId = useId();
  const ref = useRef<HTMLElement>(null);
  const shown = consent === null;

  useEffect(() => {
    const el = ref.current;
    if (!shown || !el) return;
    const body = document.body.style;
    const root = document.documentElement.style;
    const apply = () => {
      const space = `${Math.ceil(el.getBoundingClientRect().height) + 24}px`;
      body.paddingBottom = space;
      root.scrollPaddingBottom = space;
    };
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(el);
    return () => {
      observer.disconnect();
      body.paddingBottom = "";
      root.scrollPaddingBottom = "";
    };
  }, [shown]);

  if (!shown) return null; // "unknown" (máy chủ / đang hydrate) hoặc đã quyết

  const choose = (prefs: boolean) => {
    const hadFocus = ref.current?.contains(document.activeElement) ?? false;
    setConsent(prefs);
    if (hadFocus) focusMain();
  };

  return (
    <section
      ref={ref}
      aria-labelledby={titleId}
      data-cookie-banner=""
      style={{ viewTransitionName: "cookie-banner" }}
      className="fixed inset-x-3 bottom-[calc(var(--consent-offset,0px)_+_0.75rem)] z-40 mx-auto max-w-3xl rounded-2xl border bg-surface p-4 text-sm shadow-lg motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-2 sm:p-5 md:bottom-4 print:hidden"
    >
      <h2 id={titleId} className="text-base font-semibold">
        Ntt.site dùng cookie
      </h2>
      <p className="mt-1.5 text-muted-foreground">
        Cookie thiết yếu giữ bạn đăng nhập. Nếu bạn cho phép, Ntt.site ghi nhớ thêm giao diện sáng/tối và các gợi ý bạn đã
        xem. Không quảng cáo, không theo dõi. Lựa chọn áp dụng cho trình duyệt này.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button variant="outline" onClick={() => choose(true)}>
          Chấp nhận tất cả
        </Button>
        <Button variant="outline" onClick={() => choose(false)}>
          Chỉ dùng thiết yếu
        </Button>
        <Button variant="ghost" onClick={() => openCookieSettings()}>
          Tùy chỉnh
        </Button>
        <Link
          href="/quyen-rieng-tu"
          className="inline-flex min-h-10 items-center rounded-sm text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:ml-auto"
        >
          Quyền riêng tư &amp; cookie
        </Link>
      </div>
    </section>
  );
}
