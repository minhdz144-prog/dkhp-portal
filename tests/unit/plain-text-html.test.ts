import { describe, expect, it } from "vitest";
import { htmlToPlainText, plainTextToHtml } from "@/lib/plain-text-html";

describe("nội dung tin: văn bản thường → HTML an toàn", () => {
  it("đoạn văn, xuống dòng, danh sách", () => {
    expect(plainTextToHtml("Dòng 1\nDòng 2\n\nĐoạn 2")).toBe("<p>Dòng 1<br>Dòng 2</p>\n<p>Đoạn 2</p>");
    expect(plainTextToHtml("- Một\n- Hai")).toBe("<ul><li>Một</li><li>Hai</li></ul>");
  });

  it("XSS: thẻ và thuộc tính bị escape, không thành HTML", () => {
    const html = plainTextToHtml('<script>alert(1)</script> <img src=x onerror="alert(2)">');
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;script&gt;");
  });

  it("chỉ tạo liên kết cho http/https; javascript: không thành liên kết", () => {
    expect(plainTextToHtml("Xem https://ntt.edu.vn/a?b=1.")).toBe('<p>Xem <a href="https://ntt.edu.vn/a?b=1" target="_blank" rel="noopener noreferrer">https://ntt.edu.vn/a?b=1</a>.</p>');
    expect(plainTextToHtml("javascript:alert(1)")).not.toContain("<a");
  });

  it("URL chứa dấu nháy không phá được thuộc tính href", () => {
    const html = plainTextToHtml('https://x.vn/"onmouseover="alert(1)');
    expect(html).not.toMatch(/"onmouseover="/);
  });

  it("chuyển ngược để sửa: giữ nguyên văn bản", () => {
    const text = "Dòng 1\nDòng <2> & 3\n\n- A\n- B\n\nKết";
    expect(htmlToPlainText(plainTextToHtml(text))).toBe(text);
  });
});
