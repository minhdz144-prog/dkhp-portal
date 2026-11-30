import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { buildAssistantKnowledge, serializeAssistantKnowledge } from "@/lib/guide/assistant-knowledge";

/** Cùng bộ chữ cấm với `guide.test.ts` (T7.07 + RT1). */
const FORBIDDEN = [/\bdemo\b/i, /Lộ Trình/, /LoTrinh/i, /ntt\.edu\.vn/i];

describe("tri thức hướng dẫn của Trợ lý AI", () => {
  it("tệp backend/app/assistant/knowledge.json trùng từng byte với bản dựng từ nội dung hướng dẫn", () => {
    const committed = readFileSync("backend/app/assistant/knowledge.json", "utf8").replace(/\r\n/g, "\n");
    expect(committed, "sửa nội dung hướng dẫn rồi thì chạy `npm run assistant:knowledge`").toBe(serializeAssistantKnowledge());
  });

  it("chỉ mục của sinh viên, liên kết vào /huong-dan, không chữ cấm", () => {
    const { items } = buildAssistantKnowledge();
    expect(items.some((i) => i.id === "dang-ky-hoc-phan")).toBe(true);
    expect(items.some((i) => i.id === "nhap-diem")).toBe(false);
    for (const i of items) {
      expect(i.href).toMatch(/^\/huong-dan#[a-z0-9-]+$/);
      const text = JSON.stringify(i);
      for (const bad of FORBIDDEN) expect(text, `${i.id}: ${bad}`).not.toMatch(bad);
    }
  });
});
