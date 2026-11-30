/**
 * Test tải k6 — đăng ký học phần (T3.05). KHÔNG chạy trực tiếp, dùng:
 *   npm run load:race    → (a) TRANH CHẤP: 200 SV ảo bấm đăng ký CÙNG LÚC 1 lớp 50 chỗ
 *   npm run load:mixed   → (b) HỖN HỢP: tăng dần tới 200 SV ảo (chia đều 20 lớp): mở trang đăng ký → đăng ký → xem TKB → hủy
 *
 * Mỗi SV ảo dùng phiên đã đăng nhập sẵn (tests/load/.sessions.json do `load:prepare` tạo).
 * Đăng ký/hủy gọi ĐÚNG Server Action của giao diện (header Next-Action) → đi qua đủ
 * requireRole → Zod → enrollment.service (transaction, khóa theo SV, $inc có điều kiện) → AuditLog.
 */
import http from "k6/http";
import exec from "k6/execution";
import { check, sleep } from "k6";
import { Counter, Trend } from "k6/metrics";

const fx = JSON.parse(open("./.sessions.json"));
const BASE = __ENV.BASE_URL || fx.baseUrl;
const SCENARIO = __ENV.SCENARIO || "race";
const VUS = Number(__ENV.VUS || fx.cookies.length);

const raceSuccess = new Counter("race_success");
const raceFull = new Counter("race_class_full");
const raceOther = new Counter("race_other");
const actionDuration = new Trend("action_duration", true);

const scenarios = {
  race: {
    executor: "per-vu-iterations",
    vus: Math.min(VUS, fx.cookies.length),
    iterations: 1,
    maxDuration: "4m",
    exec: "race",
  },
  mixed: {
    executor: "ramping-vus",
    startVUs: 0,
    stages: [
      { duration: "30s", target: Math.min(50, VUS) },
      { duration: "30s", target: Math.min(VUS, fx.cookies.length) },
      { duration: "60s", target: Math.min(VUS, fx.cookies.length) },
      { duration: "15s", target: 0 },
    ],
    gracefulRampDown: "30s",
    exec: "mixed",
  },
};

export const options = {
  scenarios: { [SCENARIO]: scenarios[SCENARIO] },
  // (a) tranh chấp: tiêu chí là ĐÚNG (không lỗi, mọi kết quả là thành công/CLASS_FULL) — thời gian là số đo, không phải ngưỡng
  // (b) hỗn hợp: thêm ngưỡng thời gian phản hồi p95 < 3 giây
  thresholds: {
    http_req_failed: ["rate<0.01"], // < 1% lỗi HTTP
    checks: ["rate>0.99"],
    ...(SCENARIO === "mixed"
      ? {
          "http_req_duration{name:page_register}": ["p(95)<3000"],
          "action_duration{name:action_register}": ["p(95)<3000"],
        }
      : {}),
  },
  summaryTrendStats: ["avg", "med", "p(90)", "p(95)", "max"],
};

function cookieOf() {
  // idInTest bắt đầu từ 1 và duy nhất trong cả lần chạy → mỗi SV ảo 1 sinh viên riêng
  return fx.cookies[(exec.vu.idInTest - 1) % fx.cookies.length];
}

/** Gọi Server Action như trình duyệt: POST + header Next-Action, đối số là mảng JSON. */
function callAction(actionId, classSectionId, name) {
  const res = http.post(`${BASE}/sinh-vien/dang-ky-hoc-phan`, JSON.stringify([classSectionId]), {
    headers: {
      Cookie: cookieOf(),
      "Next-Action": actionId,
      "Content-Type": "text/plain;charset=UTF-8",
      Accept: "text/x-component",
      Origin: BASE,
    },
    tags: { name },
    timeout: "180s", // tranh chấp 1 lớp có thể chờ lâu — đo tới khi có kết quả thật, không cắt ở 60 giây
  });
  actionDuration.add(res.timings.duration, { name });
  const body = res.body || "";
  const code = (body.match(/"code":"([A-Z_]+)"/) || [])[1] || null;
  return { res, ok: body.includes('"ok":true'), code };
}

function getPage(path, name) {
  const res = http.get(`${BASE}${path}`, { headers: { Cookie: cookieOf() }, tags: { name }, redirects: 0 });
  check(res, { [`${name}: 200`]: (r) => r.status === 200 });
  return res;
}

export function race() {
  const r = callAction(fx.registerActionId, fx.raceSectionId, "action_register");
  check(r.res, {
    "tranh chấp: HTTP 200": (x) => x.status === 200,
    "tranh chấp: kết quả là thành công hoặc CLASS_FULL": () => r.ok || r.code === "CLASS_FULL",
  });
  if (r.ok) raceSuccess.add(1);
  else if (r.code === "CLASS_FULL") raceFull.add(1);
  else {
    raceOther.add(1);
    console.warn(`kết quả lạ: HTTP ${r.res.status} code=${r.code} ${String(r.res.body).slice(0, 200)}`);
  }
}

/** Mỗi SV ảo luôn vào cùng 1 lớp của mình; 200 SV chia đều 20 lớp (~10 SV/lớp) */
function mySection() {
  return fx.mixedSectionIds[(exec.vu.idInTest - 1) % fx.mixedSectionIds.length];
}

export function mixed() {
  getPage("/sinh-vien/dang-ky-hoc-phan", "page_register");
  sleep(1);
  const reg = callAction(fx.registerActionId, mySection(), "action_register");
  check(reg.res, { "đăng ký: thành công (hoặc đã đăng ký)": () => reg.ok || reg.code === "ALREADY_ENROLLED" });
  sleep(1);
  getPage("/sinh-vien/thoi-khoa-bieu", "page_timetable");
  sleep(1);
  const cancel = callAction(fx.cancelActionId, mySection(), "action_cancel");
  check(cancel.res, { "hủy: thành công (hoặc chưa đăng ký)": () => cancel.ok || cancel.code === "NOT_ENROLLED" });
  sleep(1);
}

function metric(data, name, stat) {
  const m = data.metrics[name];
  return m && m.values[stat] !== undefined ? m.values[stat] : null;
}

export function handleSummary(data) {
  const ms = (v) => (v === null ? "—" : `${Math.round(v)} ms`);
  const lines = [
    `\n=== Kết quả test tải: ${SCENARIO} (${BASE}) ===`,
    `Yêu cầu HTTP: ${metric(data, "http_reqs", "count")} · ${(metric(data, "http_reqs", "rate") || 0).toFixed(1)} req/s`,
    `Tỷ lệ lỗi HTTP: ${((metric(data, "http_req_failed", "rate") || 0) * 100).toFixed(2)}%`,
    `Check đạt: ${((metric(data, "checks", "rate") || 0) * 100).toFixed(2)}%`,
    `Thời gian phản hồi toàn bộ: p50 ${ms(metric(data, "http_req_duration", "med"))} · p95 ${ms(metric(data, "http_req_duration", "p(95)"))} · max ${ms(metric(data, "http_req_duration", "max"))}`,
  ];
  for (const [label, key] of [
    ["Đăng ký (action)", "action_duration{name:action_register}"],
    ["Hủy (action)", "action_duration{name:action_cancel}"],
    ["Trang đăng ký", "http_req_duration{name:page_register}"],
    ["Trang TKB", "http_req_duration{name:page_timetable}"],
  ]) {
    if (data.metrics[key] && metric(data, key, "max") > 0) lines.push(`  ${label}: p50 ${ms(metric(data, key, "med"))} · p95 ${ms(metric(data, key, "p(95)"))} · max ${ms(metric(data, key, "max"))}`);
  }
  if (SCENARIO === "race") {
    lines.push(
      `Tranh chấp: ${metric(data, "race_success", "count") || 0} thành công · ${metric(data, "race_class_full", "count") || 0} "lớp đã đầy" · ${metric(data, "race_other", "count") || 0} kết quả khác (sĩ số ${fx.raceCapacity})`,
    );
  }
  const failedThresholds = Object.entries(data.metrics)
    .filter(([, m]) => m.thresholds && Object.values(m.thresholds).some((t) => !t.ok))
    .map(([k]) => k);
  lines.push(failedThresholds.length ? `✘ Ngưỡng không đạt: ${failedThresholds.join(", ")}` : "✔ Mọi ngưỡng (thresholds) đạt", "");
  return {
    stdout: lines.join("\n"),
    [`results/${SCENARIO}-summary.json`]: JSON.stringify(data, null, 2),
  };
}
