import type { Page } from "@playwright/test";

/**
 * Rà khả năng truy cập bằng DOM (không thư viện) — tách từ `a11y.spec.ts` để spec khác (trang cần phiên riêng) dùng lại.
 * Luật: đúng 1 h1 hiện; ảnh có alt; ô nhập có nhãn; nút/liên kết có tên; id không trùng.
 */

export type Issue = { rule: string; detail: string };

/** Chạy trong trình duyệt: trả danh sách vi phạm trên trang hiện tại */
export async function audit(page: Page): Promise<Issue[]> {
  return page.evaluate(() => {
    const issues: { rule: string; detail: string }[] = [];
    const visible = (el: Element) => {
      const h = el as HTMLElement;
      if (h.closest("[hidden],[aria-hidden='true'],[inert]")) return false;
      const s = getComputedStyle(h);
      return s.display !== "none" && s.visibility !== "hidden" && (h.offsetWidth > 0 || h.offsetHeight > 0 || h.getClientRects().length > 0);
    };
    const describe = (el: Element) => `<${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${el.getAttribute("href") ? ` href="${el.getAttribute("href")}"` : ""}> ${(el as HTMLElement).outerHTML.slice(0, 120)}`;
    const byIdText = (ids: string | null) =>
      (ids ?? "")
        .split(/\s+/)
        .map((id) => (id ? document.getElementById(id)?.textContent?.trim() ?? "" : ""))
        .join(" ")
        .trim();
    const accessibleName = (el: Element): string => {
      const aria = el.getAttribute("aria-label")?.trim();
      if (aria) return aria;
      const labelled = byIdText(el.getAttribute("aria-labelledby"));
      if (labelled) return labelled;
      const text = (el as HTMLElement).innerText?.trim();
      if (text) return text;
      const imgAlt = Array.from(el.querySelectorAll("img[alt]")).map((i) => i.getAttribute("alt")).join(" ").trim();
      if (imgAlt) return imgAlt;
      const svgTitle = el.querySelector("svg title")?.textContent?.trim();
      if (svgTitle) return svgTitle;
      return el.getAttribute("title")?.trim() ?? "";
    };

    const h1 = Array.from(document.querySelectorAll("h1")).filter(visible);
    if (h1.length !== 1) issues.push({ rule: "1 thẻ h1", detail: `có ${h1.length} h1 hiển thị` });

    for (const img of Array.from(document.querySelectorAll("img"))) {
      if (!img.hasAttribute("alt")) issues.push({ rule: "ảnh thiếu alt", detail: describe(img) });
    }

    for (const el of Array.from(document.querySelectorAll("input, select, textarea"))) {
      const input = el as HTMLInputElement;
      if (["hidden", "submit", "button", "reset"].includes(input.type) || !visible(el)) continue;
      const hasLabel = (input.labels?.length ?? 0) > 0 || accessibleName(el) !== "" || !!input.placeholder?.trim();
      if (!hasLabel) issues.push({ rule: "ô nhập thiếu nhãn", detail: describe(el) });
    }

    for (const el of Array.from(document.querySelectorAll("button, a[href], [role='button'], [role='link']"))) {
      if (!visible(el)) continue;
      if (!accessibleName(el)) issues.push({ rule: "nút/liên kết không có tên", detail: describe(el) });
    }

    const seen = new Map<string, number>();
    for (const el of Array.from(document.querySelectorAll("[id]"))) seen.set(el.id, (seen.get(el.id) ?? 0) + 1);
    for (const [id, n] of seen) if (n > 1 && id) issues.push({ rule: "id trùng", detail: `#${id} × ${n}` });
    return issues;
  });
}
