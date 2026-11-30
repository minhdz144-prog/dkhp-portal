"use client";

/**
 * Focus sau khi chọn cookie (T9.03, red team #8): banner biến mất → focus không được rơi về `<body>`. Đưa về `<main>`
 * ĐANG HIỆN — Next giữ trang cũ trong `<Activity>` (ẩn) nên DOM có thể có nhiều `main`. 3 khung đều đặt `tabIndex={-1}`.
 */
export function visibleMain(): HTMLElement | null {
  return [...document.querySelectorAll<HTMLElement>("main")].find((m) => m.getClientRects().length > 0) ?? null;
}

export function isFocusable(el: Element | null): el is HTMLElement {
  return el instanceof HTMLElement && el.isConnected && el.getClientRects().length > 0 && el !== document.body;
}

export function focusMain() {
  visibleMain()?.focus({ preventScroll: true });
}
