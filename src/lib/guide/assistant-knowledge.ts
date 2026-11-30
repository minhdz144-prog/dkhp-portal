import { GUIDE_CONTENT } from "./content";
import { GUIDE_FAQ } from "./faq";

/**
 * Tri thức hướng dẫn cho Trợ lý AI (Gđ 10, công cụ `get_guide`) — dựng từ CHÍNH nội dung trang `/huong-dan` để không có 2
 * bản chữ lệch nhau. Chỉ mục của SINH VIÊN (trợ lý chỉ dành cho SV). `scripts/export-assistant-knowledge.ts` ghi ra
 * `backend/app/assistant/knowledge.json`; vitest so bản dựng trong bộ nhớ với tệp đã commit (quên sinh lại → đỏ).
 */
export type AssistantKnowledgeItem =
  | { id: string; kind: "guide"; title: string; summary: string; steps: string[]; href: string }
  | { id: string; kind: "faq"; title: string; answer: string; href: string };

export function buildAssistantKnowledge(): { source: string; items: AssistantKnowledgeItem[] } {
  const guides: AssistantKnowledgeItem[] = GUIDE_CONTENT.filter((g) => g.role === "student").map((g) => ({
    id: g.id,
    kind: "guide",
    title: g.title,
    summary: g.summary,
    steps: g.steps.map((s) => `${s.label}: ${s.text}`),
    href: `/huong-dan#${g.id}`,
  }));
  const faqs: AssistantKnowledgeItem[] = GUIDE_FAQ.map((f) => ({
    id: `hoi-${f.id}`,
    kind: "faq",
    title: f.q,
    answer: f.a.join(" "),
    href: `/huong-dan#hoi-${f.id}`,
  }));
  return { source: "src/lib/guide/content.ts + faq.ts — sinh bằng `npm run assistant:knowledge`, KHÔNG sửa tay", items: [...guides, ...faqs] };
}

/** Chuỗi JSON đúng như tệp đã commit (2 dấu cách, xuống dòng cuối). */
export function serializeAssistantKnowledge(): string {
  return `${JSON.stringify(buildAssistantKnowledge(), null, 2)}\n`;
}
