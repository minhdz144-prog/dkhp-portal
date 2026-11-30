// Chạy cùng lúc giao diện Next.js (cổng 3000) và backend FastAPI (cổng 8000) — `npm run dev`.
// Không thêm gói (concurrently…): spawn 2 tiến trình con, Ctrl+C tắt cả hai.
// Chạy riêng: `npm run dev:web` (Next) · `npm run be:dev` (FastAPI).
import { spawn } from "node:child_process";

const procs = [
  { name: "web", color: "\x1b[36m", cmd: "npx next dev", cwd: process.cwd() },
  // --no-proxy-headers: không tin X-Forwarded-For (xem app/api/deps.py client_ip)
  { name: "api", color: "\x1b[35m", cmd: "uv run uvicorn app.main:app --reload --port 8000 --no-proxy-headers", cwd: new URL("../backend", import.meta.url) },
];

const children = procs.map(({ name, color, cmd, cwd }) => {
  const child = spawn(cmd, { cwd, shell: true, stdio: ["inherit", "pipe", "pipe"], env: process.env });
  const prefix = `${color}[${name}]\x1b[0m `;
  const pipe = (stream, out) =>
    stream.on("data", (chunk) => {
      for (const line of chunk.toString().split(/\r?\n/)) if (line) out.write(prefix + line + "\n");
    });
  pipe(child.stdout, process.stdout);
  pipe(child.stderr, process.stderr);
  child.on("exit", (code) => {
    console.log(`${prefix}đã dừng (mã ${code ?? "?"})`);
    shutdown(code ?? 0);
  });
  return child;
});

let stopping = false;
function shutdown(code) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (child.exitCode !== null) continue;
    // Windows: shell:true tạo cây tiến trình → taskkill /T để tắt cả tiến trình con (node, python)
    if (process.platform === "win32") spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    else child.kill("SIGINT");
  }
  setTimeout(() => process.exit(code), 500);
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));
