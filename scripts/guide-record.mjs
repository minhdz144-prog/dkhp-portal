// QUAY VIDEO HƯỚNG DẪN (Giai đoạn 8) — `npm run guide:record [-- --grep <take>] [--no-build]`
//
// Script bọc (red team RT6): quay là thao tác GHI thật lên DB (đăng ký, nhập điểm, tạo đợt…) → lưới an toàn là seed
// TRƯỚC và SAU, kể cả khi take lỗi (finally — không dùng `&&`).
//   1. Chặn: tên DB hiệu lực (biến môi trường > .env.local) ≠ "dkhp" → dừng (không quay nhầm dkhp_prod).
//   2. npm run seed (cũng xóa login_attempts → không chạm giới hạn đăng nhập khi quay lại).
//   3. Bật backend :8000 (dùng lại nếu đang chạy) → next build (prerender cần backend).
//   4. playwright test -c playwright.guide.config.ts — quay trên `next start -p 3200`.
//   5. finally: take ĐẠT (có .json trong test-results/guide-tmp) → public/media/huong-dan/ + src/lib/guide/timeline.json;
//      npm run seed; tắt backend nếu do script bật.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { assertFakeBackend, backendHealth, FAKE_BACKEND_ENV, FAKE_WEB_ENV } from "./lib/fake-env.mjs";

const ROOT = process.cwd();
const TMP = path.join(ROOT, "test-results", "guide-tmp");
const MEDIA = path.join(ROOT, "public", "media", "huong-dan");
const TIMELINE = path.join(ROOT, "src", "lib", "guide", "timeline.json");

// Mã hóa lại sau khi quay (spike P1, nhánh ③ của cây quyết định cỡ tệp) — null = giữ nguyên tệp Playwright ghi.
// Bộ ghi của Playwright cố định VP9 `-crf 8` (gần như không nén) → mã hóa lại bằng CHÍNH ffmpeg của Playwright.
const REENCODE = { crf: 36 };

const args = process.argv.slice(2);
const noBuild = args.includes("--no-build");
const pwArgs = args.filter((a) => a !== "--no-build");

function run(cmd, opts = {}) {
  console.log(`\n▶ ${cmd}`);
  const res = spawnSync(cmd, { shell: true, stdio: "inherit", cwd: ROOT, env: process.env, ...opts });
  return res.status ?? 1;
}

function effectiveDbName() {
  const res = spawnSync("uv run --directory backend python -m app.scripts.testkit check-db", {
    shell: true,
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, PYTHONIOENCODING: "utf-8" },
  });
  if (res.status !== 0) throw new Error(`Không kiểm được DB: ${(res.stderr || res.stdout).trim().slice(-400)}`);
  return JSON.parse(res.stdout.trim().split(/\r?\n/).pop()).database;
}

/** Tên DB của backend :8000 đang chạy (`/health` → data.db); null = chưa chạy. */
async function backendDb() {
  const health = await backendHealth();
  return health ? String(health.db ?? "?") : null;
}

/** Backend đang chạy phải trỏ "dkhp" VÀ là đồ giả (AI, mail, tiền tố mật khẩu — scripts/lib/fake-env.mjs). */
async function assertRecordable(db) {
  if (db !== "dkhp") throw new Error(`Backend :8000 đang chạy trỏ DB "${db}" — tắt nó rồi chạy lại (chỉ quay trên "dkhp").`);
  await assertFakeBackend();
}

/**
 * Bật backend (hoặc dùng lại backend đang chạy) — review T8.01: backend đang chạy ở shell KHÁC có thể trỏ DB khác
 * (vd. `be:dev` với MONGODB_URI=dkhp_prod) → mọi thao tác ghi khi quay đi vào DB đó. Luôn kiểm `/health` báo đúng "dkhp".
 */
async function startBackend() {
  const running = await backendDb();
  if (running !== null) {
    await assertRecordable(running);
    return null;
  }
  console.log("\n▶ bật backend :8000");
  const child = spawn("uv run --directory backend uvicorn app.main:app --port 8000 --no-proxy-headers", {
    shell: true,
    cwd: ROOT,
    stdio: "ignore",
    env: { ...process.env, ...FAKE_BACKEND_ENV },
  });
  for (let i = 0; i < 120; i++) {
    const db = await backendDb();
    if (db !== null) {
      if (db !== "dkhp") {
        stopProcess(child);
        throw new Error(`Backend vừa bật trỏ DB "${db}" — chỉ quay trên "dkhp".`);
      }
      await assertFakeBackend();
      return child;
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  stopProcess(child);
  throw new Error("Backend không lên sau 120 s");
}

function stopProcess(child) {
  if (!child || child.exitCode !== null) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  else child.kill("SIGINT");
}

function findFfmpeg() {
  const base = process.env.PLAYWRIGHT_BROWSERS_PATH || path.join(process.env.LOCALAPPDATA || path.join(process.env.HOME || "", ".cache"), "ms-playwright");
  // so số phiên bản (so chữ thì "ffmpeg-999" đứng sau "ffmpeg-1013")
  const version = (d) => Number(d.slice("ffmpeg-".length)) || 0;
  const dir = fs.existsSync(base) ? fs.readdirSync(base).filter((d) => d.startsWith("ffmpeg-")).sort((a, b) => version(a) - version(b)).pop() : undefined;
  const exe = dir && ["ffmpeg-win64.exe", "ffmpeg-linux", "ffmpeg-mac"].map((f) => path.join(base, dir, f)).find((f) => fs.existsSync(f));
  if (!exe) throw new Error("Chưa có ffmpeg của Playwright — chạy `npx playwright install ffmpeg`");
  return exe;
}

/** Thời lượng theo ffmpeg (dòng "Duration: 00:00:28.40") — dùng khi đã mã hóa lại tệp. */
function ffmpegDuration(ffmpeg, file) {
  const res = spawnSync(ffmpeg, ["-hide_banner", "-i", file], { encoding: "utf8" });
  const m = /Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(res.stderr || "");
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
}

/**
 * Gộp take ĐẠT vào media + timeline. Trả về danh sách take đã gộp.
 * Nguyên tử theo từng take (review T8.01): mã hóa/chép ra tệp `.part` cạnh đích, đo xong mới `rename` đè tệp cũ → take
 * lỗi giữa chừng không làm hỏng media đang tốt; `.json` của take chỉ bị xóa SAU khi timeline đã ghi.
 */
function collect() {
  if (!fs.existsSync(TMP)) return [];
  const takes = fs.readdirSync(TMP).filter((f) => f.endsWith(".json"));
  if (takes.length === 0) return [];
  fs.mkdirSync(MEDIA, { recursive: true });
  const timeline = fs.existsSync(TIMELINE) ? JSON.parse(fs.readFileSync(TIMELINE, "utf8")) : {};
  const ffmpeg = REENCODE ? findFfmpeg() : null;
  const done = [];
  const merged = [];
  for (const f of takes) {
    let name = f;
    const parts = [];
    try {
      const take = JSON.parse(fs.readFileSync(path.join(TMP, f), "utf8"));
      name = `${take.id}-${take.device}`;
      const src = path.join(TMP, `${name}.webm`);
      const poster = path.join(TMP, `${name}.jpg`);
      if (!fs.existsSync(src) || !fs.existsSync(poster)) throw new Error("thiếu tệp .webm/.jpg của take");
      const dst = path.join(MEDIA, `${name}.webm`);
      const part = `${dst}.part`;
      parts.push(part);
      const entry = { ...take };
      if (ffmpeg) {
        const code = spawnSync(
          ffmpeg,
          ["-hide_banner", "-loglevel", "error", "-y", "-i", src, "-an", "-c:v", "libvpx-vp9", "-crf", String(REENCODE.crf), "-b:v", "0", "-row-mt", "1", "-deadline", "good", "-cpu-used", "2", "-f", "webm", part],
          { stdio: "inherit" },
        ).status;
        if (code !== 0) throw new Error(`mã hóa lại lỗi (mã ${code})`);
        const duration = ffmpegDuration(ffmpeg, part);
        if (duration === null) throw new Error("không đọc được thời lượng sau khi mã hóa lại");
        // ffmpeg giữ nguyên dấu thời gian khung → thời lượng gần như không đổi; ghi số đo của tệp MỚI.
        // seekableEnd = duration: số Edge đo trên tệp gốc không còn áp dụng; kiểm tua thật nằm ở E2E P2 (guide.spec).
        entry.duration = Math.round(duration * 100) / 100;
        entry.seekableEnd = entry.duration;
      } else {
        fs.copyFileSync(src, part);
      }
      const buf = fs.readFileSync(part);
      entry.bytes = buf.length;
      entry.hash = createHash("sha1").update(buf).digest("hex").slice(0, 10);
      fs.renameSync(part, dst);
      fs.copyFileSync(poster, path.join(MEDIA, `${name}.jpg`));
      const { id, device, ...rest } = entry;
      timeline[id] = { ...(timeline[id] ?? {}), [device]: rest };
      merged.push(f);
      done.push(`${name} (${(entry.bytes / 1024 / 1024).toFixed(2)} MB, ${entry.duration}s)`);
    } catch (error) {
      console.error(`✘ bỏ qua take ${name}: ${error instanceof Error ? error.message : error}`);
      for (const p of parts) fs.rmSync(p, { force: true });
    }
  }
  const sorted = Object.fromEntries(Object.keys(timeline).sort().map((k) => [k, timeline[k]]));
  fs.writeFileSync(TIMELINE, JSON.stringify(sorted, null, 2) + "\n");
  for (const f of merged) fs.rmSync(path.join(TMP, f));
  return done;
}

// Ctrl+C: Windows kết thúc node NGAY (không chạy finally) nếu không có listener → giữ tiến trình sống để finally seed lại.
// Tiến trình con (seed/build/playwright) cùng nhóm console nên vẫn nhận Ctrl+C và dừng; spawnSync trả về → finally chạy.
process.on("SIGINT", () => console.error("\n⏹ Đã nhận Ctrl+C — dừng bước hiện tại, rồi seed lại dữ liệu demo…"));

let backend = null;
let exitCode = 1;
// CHỈ khi bộ chặn đã qua mới được gộp take + seed lại (review T8.01: bản đầu seed ở finally kể cả khi bộ chặn TỪ CHỐI
// → xóa sạch đúng DB lạ mà bộ chặn định bảo vệ, vd. dkhp_prod).
let guarded = false;
try {
  const db = effectiveDbName();
  if (db !== "dkhp") throw new Error(`DB hiệu lực là "${db}" — chỉ quay trên "dkhp" (dữ liệu demo). Bỏ biến MONGODB_URI/MONGODB_DB trong shell rồi chạy lại.`);
  const apiUrl = (process.env.API_URL ?? "http://127.0.0.1:8000").replace(/\/+$/, "");
  if (!/^http:\/\/(127\.0\.0\.1|localhost):8000$/.test(apiUrl)) throw new Error(`API_URL trong shell là "${apiUrl}" — bộ quay chỉ dùng backend cục bộ :8000.`);
  // Backend đang chạy sẵn: kiểm DB + đồ giả (CHỈ ĐỌC) TRƯỚC khi seed — từ chối thì không xóa dữ liệu test tay (review Gđ 10)
  const running = await backendDb();
  if (running !== null) await assertRecordable(running);
  guarded = true;
  fs.rmSync(TMP, { recursive: true, force: true });
  if (run("npm run seed") !== 0) throw new Error("seed lỗi");
  backend = await startBackend();
  if (!noBuild || !fs.existsSync(path.join(ROOT, ".next", "BUILD_ID"))) {
    if (run("npx next build", { env: { ...process.env, ...FAKE_WEB_ENV } }) !== 0) throw new Error("next build lỗi");
  }
  exitCode = run(`npx playwright test -c playwright.guide.config.ts ${pwArgs.map((a) => JSON.stringify(a)).join(" ")}`);
} catch (error) {
  console.error(`\n✘ ${error instanceof Error ? error.message : error}`);
  exitCode = 1;
} finally {
  if (guarded) {
    try {
      const done = collect();
      console.log(done.length ? `\n✔ Đã gộp ${done.length} take:\n  ${done.join("\n  ")}` : "\n(không có take nào đạt để gộp)");
    } catch (error) {
      console.error(`✘ gộp take lỗi: ${error instanceof Error ? error.message : error}`);
      exitCode = 1;
    }
    // Lưới an toàn: seed lại sau khi quay (take lỗi giữa chừng cũng không để sót dữ liệu) — kiểm lại DB ngay trước khi seed
    let db = "?";
    try {
      db = effectiveDbName();
    } catch (error) {
      console.error(`✘ ${error instanceof Error ? error.message : error}`);
    }
    if (db !== "dkhp") {
      console.error(`✘ KHÔNG seed lại: DB hiệu lực là "${db}" — kiểm tra rồi chạy \`npm run seed\` bằng tay trên dkhp.`);
      exitCode = 1;
    } else if (run("npm run seed") !== 0) {
      console.error("✘ seed sau khi quay lỗi — chạy lại `npm run seed` bằng tay!");
      exitCode = 1;
    }
  }
  stopProcess(backend);
}
process.exit(exitCode);
