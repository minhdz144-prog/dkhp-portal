/**
 * KIỂM THỬ BẢO MẬT qua HTTP (T4.08): `npm run db:check-security`
 * Cần dev server ở cổng 3100 (`npx next dev -p 3100`) hoặc APP_URL; cần đã seed (dùng tài khoản demo).
 *
 *  1. Header bảo mật (CSP, chống clickjacking, nosniff, không lộ X-Powered-By)
 *  2. Kiểm soát truy cập: chưa đăng nhập / sai vai trò / IDOR theo lớp (A01 Broken Access Control)
 *  3. CSRF Server Action: Origin lạ bị từ chối, Origin đúng thì chạy (đối chứng)
 *  4. XSS lưu trữ: tin do PĐT soạn chứa <script> → hiển thị đã escape (A03 Injection)
 *  5. CSV injection trong tệp xuất (A03) — tên dạng công thức bị vô hiệu hóa
 *  3d. Quên mật khẩu (T11.04): dò tài khoản, spam, mã sai, khóa nội bộ — IP riêng mỗi lần chạy
 *  6. Rate limit đăng nhập (A07) — CHẠY CUỐI: sau bài này IP bị chặn đăng nhập ~60 giây
 * Phiên bị thu hồi mất hiệu lực ngay: đã có ở `npm run db:check-users`.
 * Dữ liệu kiểm thử: tin "[ZZS]…", tên đăng nhập "zzs-…" — dọn khi kết thúc.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { DEMO_PASSWORD } from "../src/lib/demo-accounts";
import { API_URL, apiCall, apiLogin, internalPost } from "./lib/api-login";
import { backendHealth, TEST_EMAIL_DOMAIN } from "./lib/fake-env.mjs";
import { testkit } from "./lib/testkit";

/** id ngẫu nhiên đúng định dạng ObjectId (24 hex) — không trỏ tới bản ghi nào */
const fakeId = () => randomBytes(12).toString("hex");

const APP = process.env.APP_URL ?? "http://localhost:3100";
let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✔" : "✘"} ${name}${detail ? ` — ${detail}` : ""}`);
}

/** Phiên thật của tài khoản demo — đăng nhập qua backend FastAPI bằng khóa nội bộ (T6.02, scripts/lib/api-login.ts). */
async function sessionCookie(username: string): Promise<string> {
  const res = await apiLogin(username, DEMO_PASSWORD);
  if (!res.ok) throw new Error(`Đăng nhập ${username} thất bại: ${res.code ?? res.status}`);
  return res.cookie;
}

const get = (p: string, cookie?: string) => fetch(`${APP}${p}`, { redirect: "manual", headers: cookie ? { cookie } : {} });

/** Tìm id Server Action trong manifest bản build hoặc bản dev (dev chia manifest theo trang). */
/**
 * MỌI id của Server Action tìm thấy trong các manifest (.next/server = bản build production, .next/dev/server = dev).
 * Id được mã hóa KHÁC NHAU giữa các lần build → nếu chỉ lấy id đầu tiên, có bản build production mới mà chạy với dev server
 * thì id sai → 409 (đã gặp Phiên 10). Bên gọi thử từng id.
 */
function findActionIds(file: string, exportedName: string): string[] {
  const roots = [path.join(".next", "server"), path.join(".next", "dev", "server")];
  const manifests: string[] = [];
  const walk = (dir: string) => {
    let entries: string[] = [];
    try {
      entries = readdirSync(dir);
    } catch {
      return;
    }
    for (const e of entries) {
      const full = path.join(dir, e);
      if (e === "server-reference-manifest.json") manifests.push(full);
      else if (statSync(full).isDirectory()) walk(full);
    }
  };
  roots.forEach(walk);
  const ids: string[] = [];
  for (const m of manifests) {
    const json = JSON.parse(readFileSync(m, "utf8")) as { node?: Record<string, { filename?: string; exportedName?: string }> };
    for (const [id, v] of Object.entries(json.node ?? {})) if (v.filename === file && v.exportedName === exportedName && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

async function main() {
  const newsIds: string[] = [];
  // T6.06: script không kết nối DB — dữ liệu cần tra (lớp có SV, lớp của GV khác) lấy qua công cụ kiểm thử của backend
  const fixture = testkit<{ someSectionId: string; foreignSectionId: string; foreignCode: string }>("security-fixture");
  let admin = "";
  try {
    console.log("1. Header bảo mật");
    const home = await get("/");
    const csp = home.headers.get("content-security-policy") ?? "";
    check("Có Content-Security-Policy, chặn nhúng khung (frame-ancestors 'none'), không cho object", csp.includes("frame-ancestors 'none'") && csp.includes("object-src 'none'") && csp.includes("default-src 'self'"));
    check("X-Frame-Options: DENY", home.headers.get("x-frame-options") === "DENY");
    check("X-Content-Type-Options: nosniff", home.headers.get("x-content-type-options") === "nosniff");
    check("Referrer-Policy + Permissions-Policy", Boolean(home.headers.get("referrer-policy")) && (home.headers.get("permissions-policy") ?? "").includes("camera=()"));
    check("Không lộ X-Powered-By", home.headers.get("x-powered-by") === null);

    console.log("\n2. Kiểm soát truy cập");
    const anonPage = await get("/sinh-vien/dang-ky-hoc-phan");
    check("Chưa đăng nhập → khu sinh viên chuyển về /dang-nhap", anonPage.status >= 300 && anonPage.status < 400 && (anonPage.headers.get("location") ?? "").includes("/dang-nhap"), `HTTP ${anonPage.status}`);
    const anonCsv = await get(`/quan-tri/lop-hoc-phan/${fakeId()}/danh-sach.csv`);
    check("Chưa đăng nhập → không tải được CSV của PĐT", anonCsv.status !== 200 && !(anonCsv.headers.get("content-type") ?? "").includes("text/csv"), `HTTP ${anonCsv.status}`);

    const student = await sessionCookie("2451010001");
    const lecturer = await sessionCookie("gv001");
    admin = await sessionCookie("phongdaotao");

    const stuOnAdmin = await get("/quan-tri", student);
    check("SV mở trang quản trị → bị chuyển đi, không thấy nội dung", stuOnAdmin.status >= 300 && stuOnAdmin.status < 400, `HTTP ${stuOnAdmin.status}`);
    const stuCsv = await get(`/quan-tri/lop-hoc-phan/${fixture.someSectionId}/danh-sach.csv`, student);
    check("SV gọi thẳng route CSV của PĐT → không nhận dữ liệu", stuCsv.status !== 200 && !(stuCsv.headers.get("content-type") ?? "").includes("text/csv"), `HTTP ${stuCsv.status}`);

    const foreign = { _id: fixture.foreignSectionId, code: fixture.foreignCode };
    const idor = await get(`/giang-vien/lop-hoc-phan/${foreign._id}/danh-sach.csv`, lecturer);
    check("IDOR: GV gv001 tải CSV lớp của GV khác → 404", idor.status === 404, `${foreign.code}: HTTP ${idor.status}`);
    const idorPage = await get(`/giang-vien/lop-hoc-phan/${foreign._id}`, lecturer);
    const idorBody = await idorPage.text();
    // notFound() trong vùng stream (sau Suspense) giữ status 200 nhưng nội dung là trang 404
    check("IDOR: GV mở trang nhập điểm lớp của GV khác → trang 404, không lộ mã lớp", !idorBody.includes(foreign.code) && (idorPage.status === 404 || idorBody.includes("Không tìm thấy")), `HTTP ${idorPage.status}`);
    const adminCsv = await get(`/quan-tri/lop-hoc-phan/${foreign._id}/danh-sach.csv`, admin);
    check("Đối chứng: PĐT tải được CSV lớp đó", adminCsv.status === 200 && (adminCsv.headers.get("content-type") ?? "").includes("text/csv"), `HTTP ${adminCsv.status}`);

    console.log("\n2b. Học phí (Gđ 14, P2)");
    const anonTuitionCsv = await get("/quan-tri/hoc-phi/cong-no.csv");
    check("Chưa đăng nhập → không tải được CSV công nợ", anonTuitionCsv.status !== 200 && !(anonTuitionCsv.headers.get("content-type") ?? "").includes("text/csv"), `HTTP ${anonTuitionCsv.status}`);
    const stuTuitionCsv = await get("/quan-tri/hoc-phi/cong-no.csv", student);
    check("SV gọi thẳng CSV công nợ → không nhận dữ liệu", stuTuitionCsv.status !== 200 && !(stuTuitionCsv.headers.get("content-type") ?? "").includes("text/csv"), `HTTP ${stuTuitionCsv.status}`);
    const gvTuitionCsv = await get("/quan-tri/hoc-phi/cong-no.csv", lecturer);
    check("GV gọi thẳng CSV công nợ → không nhận dữ liệu", gvTuitionCsv.status !== 200 && !(gvTuitionCsv.headers.get("content-type") ?? "").includes("text/csv"), `HTTP ${gvTuitionCsv.status}`);
    const adminTuitionCsv = await get("/quan-tri/hoc-phi/cong-no.csv", admin);
    check("Đối chứng: PĐT tải được CSV công nợ (no-store)", adminTuitionCsv.status === 200 && (adminTuitionCsv.headers.get("cache-control") ?? "").includes("no-store"), `HTTP ${adminTuitionCsv.status}`);
    const stuOnTuitionAdmin = await get("/quan-tri/hoc-phi", student);
    check("SV mở trang công nợ của PĐT → bị chuyển đi", stuOnTuitionAdmin.status >= 300 && stuOnTuitionAdmin.status < 400, `HTTP ${stuOnTuitionAdmin.status}`);

    console.log("\n3. CSRF — Server Action");
    await get("/sinh-vien/thong-bao-ca-nhan", student); // dev: buộc biên dịch trang để có manifest action
    const actionIds = findActionIds("src/server/actions/notification.ts", "markNotificationsReadAction");
    if (actionIds.length === 0) check("Tìm được id Server Action để thử", false, "không thấy trong manifest");
    else {
      const call = (origin: string, actionId: string) =>
        fetch(`${APP}/sinh-vien/thong-bao-ca-nhan`, {
          method: "POST",
          redirect: "manual",
          headers: { cookie: student, "Next-Action": actionId, "Content-Type": "text/plain;charset=UTF-8", Accept: "text/x-component", Origin: origin },
          body: JSON.stringify([{ ids: [] }]),
        });
      // Origin lạ: MỌI id đều phải bị từ chối
      const evilRes = await Promise.all(actionIds.map(async (id) => { const r = await call("https://evil.example", id); return { status: r.status, body: await r.text() }; }));
      check("Origin lạ (https://evil.example) → bị từ chối, action không chạy", evilRes.every((r) => r.status >= 400 && !r.body.includes('"ok":true')), evilRes.map((r) => `HTTP ${r.status}`).join(", "));
      // Đối chứng: Origin đúng → id khớp server đang chạy phải chạy được
      const goodRes = await Promise.all(actionIds.map(async (id) => { const r = await call(APP, id); return { status: r.status, body: await r.text() }; }));
      check("Đối chứng: Origin đúng → action chạy", goodRes.some((r) => r.status === 200 && r.body.includes('"ok":true')), goodRes.map((r) => `HTTP ${r.status}`).join(", "));
    }

    console.log("\n3a. Hủy lớp — Server Action (Gđ 13, không hoàn tác được)");
    // Giả cookie vai trò `lt_role=admin` → proxy (kiểm tra lạc quan) cho qua; action PHẢI tự chặn bằng phiên thật (requireRole).
    // Id lớp ngẫu nhiên: kể cả khi lọt, không lớp nào bị đổi (đối chứng PĐT → NOT_FOUND).
    await get("/quan-tri/lop-hoc-phan", admin); // dev: buộc biên dịch trang để có manifest action
    const cancelIds = findActionIds("src/server/actions/class-section.ts", "cancelClassSectionAction");
    if (cancelIds.length === 0) check("Tìm được id action hủy lớp", false, "không thấy trong manifest");
    else {
      const forged = (cookie: string) => cookie.replace(/lt_role=\w+/, "lt_role=admin");
      const cancelBody = JSON.stringify([fakeId(), { reason: "room_unavailable", note: "", confirmCode: "", expectedEnrolled: 0 }]);
      const callCancel = (cookie: string, origin: string) =>
        Promise.all(
          cancelIds.map(async (id) => {
            const r = await fetch(`${APP}/quan-tri/lop-hoc-phan`, {
              method: "POST",
              redirect: "manual",
              headers: { cookie, "Next-Action": id, "Content-Type": "text/plain;charset=UTF-8", Accept: "text/x-component", Origin: origin },
              body: cancelBody,
            });
            return { status: r.status, body: await r.text() };
          }),
        );
      const never = (rs: { body: string }[]) => rs.every((r) => !r.body.includes('"ok":true'));
      const sv = await callCancel(forged(student), APP);
      check("SV (giả cookie vai trò PĐT) → FORBIDDEN, action không chạy", never(sv) && sv.some((r) => r.body.includes("FORBIDDEN")), sv.map((r) => `HTTP ${r.status}`).join(", "));
      const gv = await callCancel(forged(lecturer), APP);
      check("GV (giả cookie vai trò PĐT) → FORBIDDEN", never(gv) && gv.some((r) => r.body.includes("FORBIDDEN")), gv.map((r) => `HTTP ${r.status}`).join(", "));
      const evil = await callCancel(admin, "https://evil.example");
      check("PĐT nhưng Origin lạ → bị từ chối", evil.every((r) => r.status >= 400) && never(evil), evil.map((r) => `HTTP ${r.status}`).join(", "));
      const good = await callCancel(admin, APP);
      check("Đối chứng: PĐT đúng Origin → chạy tới backend, lớp không tồn tại → NOT_FOUND", never(good) && good.some((r) => r.body.includes("NOT_FOUND")), good.map((r) => `HTTP ${r.status}`).join(", "));
    }

    console.log("\n3e. Thanh toán học phí — IPN công khai + Server Action (Gđ 14, P3)");
    // Chỉ khi backend ở chế độ cổng GIẢ (ký bằng bí mật THỬ) — không bao giờ gửi IPN giả tới backend nối VNPay thật.
    const payHealth = await backendHealth(API_URL);
    if (payHealth?.payment !== "fake") {
      console.log(`  (bỏ qua: backend payment = "${payHealth?.payment ?? "không rõ"}", cần "fake")`);
    } else {
      testkit("payment-fixture", "--tag", "zzs");
      try {
        const sample = testkit<{ txnRef: string; query: string }>("payment-ipn-sample", "--tag", "zzs");
        const ipn = async (q: string) => {
          const r = await fetch(`${APP}/api/thanh-toan/vnpay-ipn${q ? `?${q}` : ""}`, { redirect: "manual" });
          return { status: r.status, body: (await r.json().catch(() => ({}))) as { RspCode?: string }, cache: r.headers.get("cache-control") ?? "" };
        };
        const empty = await ipn("");
        check("IPN không tham số → 97 (HTTP 200, no-store)", empty.status === 200 && empty.body.RspCode === "97" && empty.cache.includes("no-store"), JSON.stringify(empty.body));
        const forgedHash = sample.query.replace(/vnp_SecureHash=([0-9a-f])/, (_m, c: string) => `vnp_SecureHash=${c === "0" ? "1" : "0"}`);
        check("IPN sửa 1 ký tự chữ ký → 97", (await ipn(forgedHash)).body.RspCode === "97");
        const forgedAmount = sample.query.replace(/vnp_Amount=\d+/, "vnp_Amount=100");
        check("IPN sửa số tiền (giữ chữ ký cũ) → 97", (await ipn(forgedAmount)).body.RspCode === "97");
        check("IPN tham số TRÙNG tên (TxnRef chèn trước) → 97", (await ipn(`vnp_TxnRef=HP000000AAAAAAAAAAAA&${sample.query}`)).body.RspCode === "97");
        const first = await ipn(sample.query);
        const again = await ipn(sample.query);
        check("IPN đúng chữ ký (bí mật THỬ) → 00, gửi lại → 02", first.body.RspCode === "00" && again.body.RspCode === "02", `${first.body.RspCode} → ${again.body.RspCode}`);
        const direct = await fetch(`${API_URL}/payments/vnpay/ipn`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ query: sample.query }) });
        check("Gọi thẳng IPN của FastAPI không có khóa nội bộ → 403", direct.status === 403, `HTTP ${direct.status}`);

        await get("/sinh-vien/hoc-phi", student); // dev: buộc biên dịch trang để có manifest action
        const createIds = findActionIds("src/server/actions/payment.ts", "createPaymentAction");
        if (createIds.length === 0) check("Tìm được id action tạo lệnh thanh toán", false, "không thấy trong manifest");
        else {
          const r = await Promise.all(
            createIds.map(async (id) => {
              const res = await fetch(`${APP}/sinh-vien/hoc-phi`, {
                method: "POST",
                redirect: "manual",
                headers: { cookie: student, "Next-Action": id, "Content-Type": "text/plain;charset=UTF-8", Accept: "text/x-component", Origin: "https://evil.example" },
                body: JSON.stringify([fakeId(), 1_000_000]),
              });
              return { status: res.status, body: await res.text() };
            }),
          );
          check("Tạo lệnh thanh toán với Origin lạ → bị từ chối", r.every((x) => x.status >= 400 && !x.body.includes('"ok":true')), r.map((x) => `HTTP ${x.status}`).join(", "));
        }
        await get("/quan-tri/hoc-phi", admin);
        const refundIds = findActionIds("src/server/actions/tuition.ts", "markTuitionRefundAction");
        if (refundIds.length === 0) check("Tìm được id action đánh dấu đã hoàn", false, "không thấy trong manifest");
        else {
          const forged = student.replace(/lt_role=\w+/, "lt_role=admin");
          const r = await Promise.all(
            refundIds.map(async (id) => {
              const res = await fetch(`${APP}/quan-tri/hoc-phi`, {
                method: "POST",
                redirect: "manual",
                headers: { cookie: forged, "Next-Action": id, "Content-Type": "text/plain;charset=UTF-8", Accept: "text/x-component", Origin: APP },
                body: JSON.stringify([{ studentId: fakeId(), semesterId: fakeId(), expectedAmount: 1, note: "" }]),
              });
              return { status: res.status, body: await res.text() };
            }),
          );
          check("SV giả cookie vai trò PĐT → đánh dấu đã hoàn bị FORBIDDEN", r.every((x) => !x.body.includes('"ok":true')) && r.some((x) => x.body.includes("FORBIDDEN")), r.map((x) => `HTTP ${x.status}`).join(", "));
        }
      } finally {
        testkit("payment-undo", "--tag", "zzs");
      }
    }

    console.log("\n3b. Trợ lý AI — route handler /api/tro-ly (KHÔNG có kiểm Origin tự động như Server Action)");
    // SV đã đồng ý → nếu bỏ kiểm Origin, yêu cầu đi tiếp (không bị chặn ở bước đồng ý) — mã FORBIDDEN chứng minh chặn ở Origin.
    // KHÔNG gửi yêu cầu hợp lệ: backend đang chạy có thể là Gemini thật (tốn hạn mức).
    testkit("assistant-consent", "--student", "2451010001");
    try {
      const askBody = JSON.stringify({ text: "Xin chào", clientId: "3f1c2b4a-5d6e-4f70-8a9b-0c1d2e3f4a5b" });
      const ask = (headers: Record<string, string>) =>
        fetch(`${APP}/api/tro-ly`, { method: "POST", redirect: "manual", headers: { "content-type": "application/json", ...headers }, body: askBody });
      const evil = await ask({ cookie: student, origin: "https://evil.example" });
      check("Origin lạ → 403 FORBIDDEN", evil.status === 403 && (await evil.json()).code === "FORBIDDEN", `HTTP ${evil.status}`);
      const noOrigin = await ask({ cookie: student });
      check("Thiếu Origin → 403", noOrigin.status === 403, `HTTP ${noOrigin.status}`);
      const anonAsk = await ask({ origin: APP });
      check("Chưa đăng nhập → 401", anonAsk.status === 401, `HTTP ${anonAsk.status}`);
      const gvAsk = await ask({ cookie: lecturer, origin: APP });
      check("Giảng viên → 403", gvAsk.status === 403, `HTTP ${gvAsk.status}`);
      const plain = await ask({ cookie: student, origin: APP, "content-type": "text/plain" });
      check("Không phải JSON → 415", plain.status === 415, `HTTP ${plain.status}`);
      const anonStatus = await get("/api/tro-ly");
      check("GET trạng thái: chưa đăng nhập → 401", anonStatus.status === 401, `HTTP ${anonStatus.status}`);
      const gvStatus = await get("/api/tro-ly", lecturer);
      check("GET trạng thái: giảng viên → 403", gvStatus.status === 403, `HTTP ${gvStatus.status}`);
    } finally {
      testkit("assistant-reset", "--student", "2451010001");
    }

    console.log("\n3c. Tải dữ liệu của tôi — route handler POST (T11.02)");
    const exportAs = (headers: Record<string, string>) => fetch(`${APP}/sinh-vien/tai-khoan/du-lieu`, { method: "POST", redirect: "manual", headers });
    const exEvil = await exportAs({ cookie: student, origin: "https://evil.example" });
    check("Origin lạ → 403, không có tệp", exEvil.status === 403 && !(exEvil.headers.get("content-type") ?? "").includes("json"), `HTTP ${exEvil.status}`);
    const exNone = await exportAs({ cookie: student });
    check("Thiếu Origin → 403", exNone.status === 403, `HTTP ${exNone.status}`);
    const exOk = await exportAs({ cookie: student, origin: APP });
    const exBody = exOk.status === 200 ? await exOk.text() : "";
    check("Đối chứng: đúng Origin → tệp JSON của chính mình, không id nội bộ", exOk.status === 200 && exBody.includes("2451010001") && !/[0-9a-f]{24}/.test(exBody), `HTTP ${exOk.status}`);
    const exGet = await get("/sinh-vien/tai-khoan/du-lieu", student);
    check("GET không bao giờ xuất dữ liệu", exGet.status >= 300 && exGet.status < 400, `HTTP ${exGet.status}`);

    console.log("\n3d. Quên mật khẩu (T11.04)");
    const resetIp = `zzs-reset-${Date.now()}`;
    const noKey = await fetch(`${API_URL}/auth/password-reset/request`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "2451010001" }),
    });
    check("Gọi thẳng API không có khóa nội bộ → 403", noKey.status === 403, `HTTP ${noKey.status}`);
    type Reset = { status: number; body: { ok: boolean; code?: string | null; error?: string; data?: { requestId?: string } | null } };
    const reset = async (step: string, body: unknown): Promise<Reset> => {
      const res = await internalPost(`/auth/password-reset/${step}`, body, resetIp);
      return { status: res.status, body: (await res.json()) as Reset["body"] };
    };
    const shapeOf = (r: Reset) => JSON.stringify({ status: r.status, ok: r.body.ok, code: r.body.code ?? null, keys: Object.keys(r.body.data ?? {}) });
    // Phải có email trường cấp thật sự (email seed .local cũng bị coi như không có); không gọi flush → không thư nào được gửi
    const resetUser = "zzs-reset"; // trùng SECURITY_RESET_USER ở testkit (dọn cả tài khoản lẫn bộ đếm)
    testkit("accounts-create", JSON.stringify([{ username: resetUser, name: "Kiểm thử", role: "student", email: `zzs.reset@${TEST_EMAIL_DOMAIN}` }]), "MatKhauThu@1");
    const real = await reset("request", { username: resetUser });
    const ghost = await reset("request", { username: "zzs-khong-co" }); // trùng SECURITY_GHOST ở testkit (dọn theo băm)
    const boss = await reset("request", { username: "phongdaotao" });
    if (real.body.code === "RESET_DISABLED") {
      check("Backend đang tắt gửi mail → nói thật là đang tắt (không giả vờ đã gửi)", ghost.body.code === "RESET_DISABLED" && boss.body.code === "RESET_DISABLED");
    } else {
      check("Tài khoản thật / không có / PĐT → phản hồi cùng hình dạng", shapeOf(real) === shapeOf(ghost) && shapeOf(real) === shapeOf(boss), shapeOf(real));
      const guess = { code: "00000000", newPassword: "MatKhauThu@1" };
      const answers = [
        await reset("confirm", { requestId: real.body.data?.requestId, ...guess }),
        await reset("confirm", { requestId: ghost.body.data?.requestId, ...guess }),
        await reset("confirm", { requestId: "x".repeat(43), ...guess }),
      ];
      check(
        "Mã sai: yêu cầu thật / giả / không tồn tại → cùng 1 câu",
        answers.every((r) => r.status === 200 && r.body.code === "RESET_INVALID" && r.body.error === answers[0].body.error),
        answers[0].body.error ?? "",
      );
    }
    const flushed = await reset("flush", { requestId: "y".repeat(43) });
    check("flush không tiết lộ có gửi mail hay không", flushed.status === 200 && JSON.stringify(flushed.body) === '{"ok":true,"data":null}', JSON.stringify(flushed.body));

    console.log("\n4. XSS lưu trữ");
    const payload = `<script>alert("xss")</script><img src=x onerror=alert(1)>`;
    // Tạo tin qua API backend bằng phiên PĐT demo (như Server Action của trang quản trị tin)
    const saved = await apiCall<{ id: string; slug: string }>(admin, "POST", "/admin/news", { title: `[ZZS] Kiểm thử XSS ${Date.now()}`, tag: "", category: "dao-tao", excerpt: payload, content: `Dòng 1\n${payload}`, isPublished: true });
    if (!saved.ok) check("Tạo tin kiểm thử", false, saved.error);
    else {
      newsIds.push(saved.data.id);
      const page = await get(`/thong-bao/bai/${saved.data.slug}`);
      const html = await page.text();
      check("Trang tin trả 200", page.status === 200, `HTTP ${page.status}`);
      check("Không có <script>alert / onerror= thật trong HTML", !html.includes('<script>alert("xss")') && !/<img[^>]+onerror=/i.test(html));
      check("Payload hiển thị dạng chữ đã escape (&lt;script&gt;)", html.includes("&lt;script&gt;"));
    }

    console.log("\n5. CSV injection — xem `npm run db:check-grades` mục E (tên SV '=HYPERLINK(…)' bị thêm dấu ')");

    console.log("\n6. Đăng nhập: không vòng qua Next được + rate limit (chạy cuối)");
    // Từ review T6.04 rewrites chỉ mở /api/py/health → trình duyệt không chạm được /auth/login (404 ở Next);
    // kể cả gọi thẳng cổng FastAPI thì thiếu khóa nội bộ vẫn 403 (pytest tests/test_health.py)
    const direct = await fetch(`${APP}/api/py/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: APP, "x-client-ip": "1.2.3.4" },
      body: JSON.stringify({ username: "zzs-khong-ton-tai", password: "sai-mat-khau" }),
    });
    check("Gọi thẳng /api/py/auth/login → không tới được backend (404)", direct.status === 404, `HTTP ${direct.status}`);
    const health = await fetch(`${APP}/api/py/health`);
    check("/api/py/health vẫn mở (kiểm tra sống)", health.status === 200, `HTTP ${health.status}`);
    // Server Next gửi IP thật của người dùng (X-Client-IP) → 11 lần sai từ 1 IP.
    // ⚠ Mỗi lần 1 TÊN KHÁC: nếu dùng 1 tên, sau 5 lần sai tài khoản bị KHÓA TẠM (cũng 429, mã ACCOUNT_LOCKED) →
    // kiểm thử "có 429" đạt dù rate limit theo IP hỏng (bản cũ mắc lỗi này — phát hiện ở T6.02).
    const ip = `zzs-ip-${Date.now()}`; // IP mới mỗi lần chạy (lần chạy trước còn trong cửa sổ 60 giây)
    const codes: string[] = [];
    for (let i = 0; i < 11; i++) codes.push((await apiLogin(`zzs-rl-${i}`, "sai-mat-khau", ip)).code ?? "OK");
    check(
      "10 lần sai đầu từ 1 IP → sai thông tin; lần 11 → RATE_LIMITED (tối đa 10 lần/phút/IP)",
      codes.slice(0, 10).every((c) => c === "INVALID_CREDENTIALS") && codes[10] === "RATE_LIMITED",
      codes.join(","),
    );
    const otherIp = await apiLogin("zzs-rl-khac", "sai-mat-khau", `${ip}-khac`);
    check("IP khác không bị ảnh hưởng (vẫn sai thông tin, không bị chặn)", otherIp.code === "INVALID_CREDENTIALS", String(otherIp.code));
  } finally {
    for (const id of newsIds) if (admin) await apiCall(admin, "DELETE", `/admin/news/${id}`).catch(() => {});
    testkit("security-cleanup"); // lượt tải dữ liệu của SV demo + tin [ZZS] còn sót + khóa tạm của tên "zzs-…"
    console.log("\nĐã dọn dữ liệu kiểm thử. (IP giả lập 'zzs-ip-…' bị chặn ~60 giây — không ảnh hưởng IP thật.)");
  }
  console.log(`Kết quả: ${passed} đạt, ${failed} lỗi`);
  if (failed) process.exitCode = 1;
}

main()
  .catch((e: unknown) => {
    console.error("✘ Lỗi:", e instanceof Error ? `${e.message}\n${e.stack}` : e);
    process.exitCode = 1;
  })
  .finally(() => process.exit());
