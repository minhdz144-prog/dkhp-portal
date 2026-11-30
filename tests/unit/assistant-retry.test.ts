import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { ChatMessage } from "@/components/features/assistant/assistant-store";
import { MessageItem } from "@/components/features/assistant/message-item";

/**
 * "Thử lại" hiện ngay khi nhận `error`, nhưng luồng còn vài mili giây mới đóng — bấm lúc đó store bỏ qua (đang chạy) và cú bấm mất
 * không dấu vết (cổng E2E Giai đoạn 11 bắt được, chập chờn). Nút phải khóa tới khi luồng đóng.
 */
const message: ChatMessage = { id: "m1", role: "assistant", text: "", status: "error", errorMessage: "Có lỗi khi trả lời.", retry: true };

/** Thẻ mở của nút "Thử lại" trong HTML dựng ra. */
function retryTag(busy: boolean): string {
  const html = renderToStaticMarkup(createElement(MessageItem, { message, busy, onRetry: () => {} }));
  const before = html.slice(0, html.indexOf("Thử lại"));
  const open = before.slice(before.lastIndexOf("<button"));
  return open.slice(0, open.indexOf(">") + 1);
}

describe("nút Thử lại của Trợ lý", () => {
  it("luồng chưa đóng → khóa", () => {
    expect(retryTag(true)).toContain('disabled=""'); // thuộc tính, không phải lớp Tailwind `disabled:…`
  });

  it("luồng đã đóng → bấm được", () => {
    expect(retryTag(false)).toContain("<button");
    expect(retryTag(false)).not.toContain('disabled=""');
  });
});
