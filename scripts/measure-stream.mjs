/**
 * ĐO "CHỮ CHẢY DẦN" qua route handler `/api/tro-ly` (Gđ 10, red team #11): in thời điểm từng mảnh NDJSON tới tay client.
 * Nếu mọi mảnh tới cùng lúc ở cuối → có chặng đang GOM luồng (proxy/nền tảng) — NDJSON vẫn đúng, chỉ mất hiệu ứng chảy.
 *
 *   node scripts/measure-stream.mjs [baseURL] [câu hỏi]
 *
 * Dùng phiên SV demo đã lưu bởi E2E (`tests/e2e/.auth/student.json`) — chạy `npx playwright test --project=setup` trước;
 * SV cần đã đồng ý (`uv run --directory backend python -m app.scripts.testkit assistant-consent --student 2451010001`).
 * Mặc định hỏi câu AI giả có độ trễ giữa các mảnh (backend chạy `AI_PROVIDER=fake`).
 */
import { readFileSync } from "node:fs";

const base = (process.argv[2] ?? "http://localhost:3100").replace(/\/+$/, "");
const question = process.argv[3] ?? "Mình còn thiếu bao nhiêu tín chỉ để tốt nghiệp?";
const state = JSON.parse(readFileSync("tests/e2e/.auth/student.json", "utf8"));
const cookie = state.cookies
  .filter((c) => c.name.startsWith("lt_"))
  .map((c) => `${c.name}=${c.value}`)
  .join("; ");

const t0 = performance.now();
const ms = () => Math.round(performance.now() - t0);
const res = await fetch(`${base}/api/tro-ly`, {
  method: "POST",
  headers: { "content-type": "application/json", origin: new URL(base).origin, cookie },
  body: JSON.stringify({ text: question, clientId: crypto.randomUUID() }),
});
console.log(`${ms()} ms  HTTP ${res.status} ${res.headers.get("content-type")}`);
if (!res.body || !(res.headers.get("content-type") ?? "").includes("ndjson")) {
  console.log(await res.text());
  process.exit(1);
}
const reader = res.body.getReader();
const decoder = new TextDecoder();
const arrivals = [];
for (;;) {
  const { value, done } = await reader.read();
  if (done) break;
  const text = decoder.decode(value, { stream: true });
  const kinds = [...text.matchAll(/"t":"(\w+)"/g)].map((m) => m[1]).join(",");
  arrivals.push(ms());
  console.log(`${String(ms()).padStart(6)} ms  ${String(value.byteLength).padStart(5)} B  ${kinds}`);
}
const spread = arrivals.length > 1 ? arrivals.at(-1) - arrivals[0] : 0;
console.log(`→ ${arrivals.length} mảnh, mảnh đầu ${arrivals[0]} ms, trải dài ${spread} ms ${arrivals.length > 2 && spread > 300 ? "(CHẢY DẦN ✓)" : "(có thể bị GOM)"}`);
