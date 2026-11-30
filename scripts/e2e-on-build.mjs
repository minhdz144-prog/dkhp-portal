// CỔNG E2E TRÊN BẢN BUILD — `node scripts/e2e-on-build.mjs [tham số của playwright test] [--guard] [--security] [--no-build]`
//
// Dev server có lớp phủ lỗi, biên dịch lần đầu chậm và hiện cả lỗi chỉ có ở dev → cổng cuối chạy trên `next start` (cổng 3200).
//   1. Chặn: tên DB hiệu lực ≠ "dkhp" → dừng (E2E ghi dữ liệu thật). KHÔNG seed (hỏi Minh trước).
//   2. Backend :8000: dùng lại nếu đang chạy VÀ là đồ giả (scripts/lib/fake-env.mjs), không thì tự bật.
//   3. next build (prerender cần backend) → next start -p 3200 → playwright test với E2E_BASE_URL.
//   4. --guard / --security: chạy thêm `check-guard` / `check-security` (security CUỐI — chặn IP ~60 giây).
//   5. finally: tắt server do script bật.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { assertFakeBackend, backendHealth, FAKE_BACKEND_ENV, FAKE_WEB_ENV } from "./lib/fake-env.mjs";

const ROOT = process.cwd();
const APP = "http://localhost:3200";
const own = ["--guard", "--security", "--no-build"];
const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => own.includes(a)));
const pwArgs = args.filter((a) => !own.includes(a));

function run(cmd, env = {}) {
  console.log(`\n▶ ${cmd}`);
  return spawnSync(cmd, { shell: true, stdio: "inherit", cwd: ROOT, env: { ...process.env, ...env } }).status ?? 1;
}

function stop(child) {
  if (!child || child.exitCode !== null) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  else child.kill("SIGINT");
}

async function waitFor(label, ready, seconds = 120) {
  for (let i = 0; i < seconds; i++) {
    if (await ready()) return;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`${label} không lên sau ${seconds} s`);
}

const up = async (url) => {
  try {
    return (await fetch(url, { redirect: "manual" })).status < 500;
  } catch {
    return false;
  }
};

let backend = null;
let web = null;
let code = 1;
process.on("SIGINT", () => console.error("\n⏹ Đã nhận Ctrl+C — dừng bước hiện tại rồi tắt server…"));
try {
  const check = spawnSync("uv run --directory backend python -m app.scripts.testkit check-db", {
    shell: true,
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, PYTHONIOENCODING: "utf-8" },
  });
  if (check.status !== 0) throw new Error(`Không kiểm được DB: ${(check.stderr || check.stdout).trim().slice(-400)}`);
  const db = JSON.parse(check.stdout.trim().split(/\r?\n/).pop()).database;
  if (db !== "dkhp") throw new Error(`DB hiệu lực là "${db}" — chỉ chạy E2E trên "dkhp".`);

  if ((await backendHealth()) === null) {
    console.log("\n▶ bật backend :8000 (đồ giả)");
    backend = spawn("uv run --directory backend uvicorn app.main:app --port 8000 --no-proxy-headers", {
      shell: true,
      cwd: ROOT,
      stdio: "ignore",
      env: { ...process.env, ...FAKE_BACKEND_ENV },
    });
    await waitFor("Backend", async () => (await backendHealth()) !== null);
  }
  await assertFakeBackend();

  if (!flags.has("--no-build") || !fs.existsSync(path.join(ROOT, ".next", "BUILD_ID"))) {
    if (run("npx next build", FAKE_WEB_ENV) !== 0) throw new Error("next build lỗi");
  }
  if (await up(APP)) throw new Error("Cổng 3200 đang có server khác — tắt nó (không chắc là bản build này).");
  console.log("\n▶ next start -p 3200");
  web = spawn("npx next start -p 3200", { shell: true, cwd: ROOT, stdio: "ignore", env: { ...process.env, ...FAKE_WEB_ENV } });
  await waitFor("next start", () => up(APP));

  code = run(`npx playwright test ${pwArgs.map((a) => JSON.stringify(a)).join(" ")}`, { E2E_BASE_URL: APP });
  if (code === 0 && flags.has("--guard")) code = run("npm run db:check-guard", { CHECK_APP_URL: APP });
  if (code === 0 && flags.has("--security")) code = run("npm run db:check-security", { APP_URL: APP });
} catch (error) {
  console.error(`\n✘ ${error instanceof Error ? error.message : error}`);
  code = 1;
} finally {
  stop(web);
  stop(backend);
}
process.exit(code);
