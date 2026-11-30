/**
 * Sinh `backend/app/assistant/knowledge.json` (tri thức hướng dẫn cho Trợ lý AI) từ `src/lib/guide/*`.
 * Chạy: `npm run assistant:knowledge` (sau khi sửa nội dung hướng dẫn — vitest `assistant-knowledge.test.ts` nhắc nếu quên).
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { serializeAssistantKnowledge } from "@/lib/guide/assistant-knowledge";

const out = join(process.cwd(), "backend", "app", "assistant", "knowledge.json");
writeFileSync(out, serializeAssistantKnowledge(), "utf8");
console.log(`Đã ghi ${out}`);
process.exit(0);
