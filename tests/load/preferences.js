/**
 * Test tải k6 — LƯU NGUYỆN VỌNG (Gđ 12, T12.05). KHÔNG chạy trực tiếp, dùng:
 *   npm run load:prefs-prepare → (cửa sổ khác) npm run start:load → npm run load:preferences
 *   → npm run load:prefs-allocate → npm run load:prefs-verify → npm run load:cleanup
 *
 * 200 SV ảo lưu nguyện vọng CÙNG LÚC rồi SỬA lại 1 lần (nonce mới → biên nhận mới) qua ĐÚNG Server Action của giao diện
 * (`savePreferenceAction`, header Next-Action) → requireRole → Zod → FastAPI (đợt mở, đối tượng, lớp hợp lệ, 30 lần/giờ,
 * upsert + xem trước "nếu bạn bốc thăm lượt đầu"). Mỗi SV 3 học phần (xoay vòng → cầu đều 100 SV/HP, cung 50 chỗ/HP).
 */
import http from "k6/http";
import exec from "k6/execution";
import { check, sleep } from "k6";
import { Counter, Trend } from "k6/metrics";

const fx = JSON.parse(open("./.prefs.json"));
const BASE = __ENV.BASE_URL || fx.baseUrl;
const VUS = Math.min(Number(__ENV.VUS || fx.cookies.length), fx.cookies.length);

const saved = new Counter("pref_saved");
const failed = new Counter("pref_failed");
const actionDuration = new Trend("action_duration", true);

export const options = {
  scenarios: { preferences: { executor: "per-vu-iterations", vus: VUS, iterations: 1, maxDuration: "4m", exec: "preferences" } },
  thresholds: { http_req_failed: ["rate<0.01"], checks: ["rate>0.99"] },
  summaryTrendStats: ["avg", "med", "p(90)", "p(95)", "max"],
};

const idx = () => exec.vu.idInTest - 1;
const cookieOf = () => fx.cookies[idx() % fx.cookies.length];

/** Nguyện vọng tất định theo SV ảo: 3 học phần liên tiếp (xoay vòng), 30% ghim 1 lớp, sở thích theo chẵn/lẻ. */
function wishOf(i, edited) {
  const n = fx.courses.length;
  const picked = [0, 1, 2].map((k) => fx.courses[(i + k) % n]);
  const ordered = edited ? [picked[1], picked[0], picked[2]] : picked;
  return {
    courses: ordered.map((c, k) => ({ courseId: c.courseId, sectionIds: k === 0 && i % 10 < 3 ? [c.sectionIds[i % c.sectionIds.length]] : [] })),
    prefs: { avoidEarly: false, avoidEvening: i % 2 === 1, compactDays: edited, freeDay: null, minimizeGaps: false },
  };
}

function save(input, name) {
  const res = http.post(`${BASE}/sinh-vien/nguyen-vong`, JSON.stringify([fx.periodId, input]), {
    headers: {
      Cookie: cookieOf(),
      "Next-Action": fx.saveActionId,
      "Content-Type": "text/plain;charset=UTF-8",
      Accept: "text/x-component",
      Origin: BASE,
    },
    tags: { name },
    timeout: "120s",
  });
  actionDuration.add(res.timings.duration, { name });
  const body = res.body || "";
  const receipt = (body.match(/"receipt":"([0-9a-f]{64})"/) || [])[1] || null;
  const ok = res.status === 200 && body.includes('"ok":true') && receipt !== null;
  if (ok) saved.add(1);
  else {
    failed.add(1);
    console.warn(`lưu lỗi: HTTP ${res.status} ${String(body).slice(0, 200)}`);
  }
  return { res, ok, receipt };
}

export function preferences() {
  const first = save(wishOf(idx(), false), "action_save");
  check(first.res, { "lưu lần 1: thành công + có biên nhận": () => first.ok });
  sleep(1);
  const again = save(wishOf(idx(), true), "action_resave");
  check(again.res, {
    "sửa + lưu lại: thành công": () => again.ok,
    "biên nhận ĐỔI (nonce mới)": () => again.receipt !== null && again.receipt !== first.receipt,
  });
}

function metric(data, name, stat) {
  const m = data.metrics[name];
  return m && m.values[stat] !== undefined ? m.values[stat] : null;
}

export function handleSummary(data) {
  const ms = (v) => (v === null ? "—" : `${Math.round(v)} ms`);
  const lines = [
    `\n=== Kết quả test tải: lưu nguyện vọng (${BASE}) ===`,
    `Yêu cầu HTTP: ${metric(data, "http_reqs", "count")} · ${(metric(data, "http_reqs", "rate") || 0).toFixed(1)} req/s · lỗi ${((metric(data, "http_req_failed", "rate") || 0) * 100).toFixed(2)}% · check ${((metric(data, "checks", "rate") || 0) * 100).toFixed(2)}%`,
    `Lưu thành công: ${metric(data, "pref_saved", "count") || 0} · lỗi: ${metric(data, "pref_failed", "count") || 0}`,
  ];
  for (const [label, key] of [
    ["Lưu lần 1 (action)", "action_duration{name:action_save}"],
    ["Sửa + lưu lại (action)", "action_duration{name:action_resave}"],
  ]) {
    if (data.metrics[key]) lines.push(`  ${label}: p50 ${ms(metric(data, key, "med"))} · p95 ${ms(metric(data, key, "p(95)"))} · max ${ms(metric(data, key, "max"))}`);
  }
  return { stdout: lines.join("\n") + "\n", "results/preferences-summary.json": JSON.stringify(data, null, 2) };
}
