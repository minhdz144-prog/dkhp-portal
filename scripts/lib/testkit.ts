import { spawnSync } from "node:child_process";

/**
 * Gọi công cụ dữ liệu kiểm thử của backend (`backend/app/scripts/testkit.py`) — script HTTP phía Next KHÔNG kết nối
 * MongoDB trực tiếp nữa (T6.06 gỡ Mongoose/Better Auth). Kết quả: JSON 1 dòng ở stdout.
 * Cần `uv` trên PATH (như `npm run be:dev`).
 */
export function testkit<T = unknown>(...args: string[]): T {
  const res = spawnSync("uv", ["run", "--directory", "backend", "python", "-m", "app.scripts.testkit", ...args], {
    cwd: process.cwd(), // npm / Playwright luôn chạy từ thư mục gốc dự án
    encoding: "utf8",
    env: { ...process.env, PYTHONIOENCODING: "utf-8" },
  });
  if (res.error) throw new Error(`Không chạy được testkit (cần uv trên PATH): ${res.error.message}`);
  if (res.status !== 0) throw new Error(`testkit ${args[0]} lỗi (mã ${res.status}): ${(res.stderr || res.stdout).trim().slice(-500)}`);
  const line = res.stdout.trim().split(/\r?\n/).pop() ?? "null";
  return JSON.parse(line) as T;
}
