"use client";

/**
 * Nút vừa bấm biến mất (chip gợi ý, "Thử lại", khối đồng ý) → đưa focus về ô nhập thay vì để rơi xuống `<body>`
 * (review Gđ 10). Đợi 1 khung hình để ô nhập kịp render.
 */
export function focusComposer() {
  requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>("[data-assistant-input]")?.focus());
}
