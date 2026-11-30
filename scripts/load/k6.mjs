/**
 * Chạy k6 bản zip trong `.tools/k6/` (không cài vào hệ thống); không có thì dùng `k6` trên PATH.
 *   node scripts/load/k6.mjs race | mixed     (npm run load:race / load:mixed)
 *   node scripts/load/k6.mjs preferences      (npm run load:preferences — lưu nguyện vọng, tests/load/preferences.js)
 * Chạy từ thư mục tests/load để `open("./.sessions.json")` và file kết quả nằm cạnh kịch bản.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";

const scenario = process.argv[2] ?? "race";
const local = path.resolve(".tools", "k6", process.platform === "win32" ? "k6.exe" : "k6");
const bin = existsSync(local) ? local : "k6";
const cwd = path.resolve("tests", "load");
mkdirSync(path.join(cwd, "results"), { recursive: true });

const result = spawnSync(bin, ["run", "--quiet", "-e", `SCENARIO=${scenario}`, ...process.argv.slice(3), scenario === "preferences" ? "preferences.js" : "register.js"], {
  cwd,
  stdio: "inherit",
});
if (result.error) {
  console.error("✘ Không chạy được k6:", result.error.message, "— tải bản zip vào .tools/k6/ (xem docs/kiem-thu-tai.md)");
  process.exit(1);
}
process.exit(result.status ?? 1);
