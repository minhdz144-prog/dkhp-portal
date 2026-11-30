/**
 * Kiểm tra PHÂN QUYỀN đầu-cuối qua HTTP thật (proxy + layout). Cần dev server đang chạy:
 *   npm run dev -- --port 3100     (cửa sổ 1)
 *   npm run db:check-guard         (cửa sổ 2)
 * Tạo 2 tài khoản kiểm thử (student, admin) → chạy kịch bản → xóa tài khoản. Từ T6.06 tạo/xóa tài khoản qua công cụ
 * dữ liệu kiểm thử của backend (`scripts/lib/testkit.ts`) — script không kết nối DB trực tiếp.
 */
import { apiLogin } from "./lib/api-login";
import { testkit } from "./lib/testkit";

const APP = process.env.CHECK_APP_URL ?? "http://localhost:3100";
// Câu CHỈ có trong NỘI DUNG trang /quan-tri (sau requirePageUser) — không nằm ở khung tĩnh của layout,
// nên tìm thấy nó = nội dung trang quản trị bị lộ. (Không dò "Khu vực …": chuỗi đó nằm ở thanh trên, ai cũng thấy.)
const ADMIN_PAGE_MARKER = "Thiết lập học kỳ, mở lớp học phần";
const PASSWORD = "MatKhauDemo@2026";
const ACCOUNTS = [
  { username: "kiemthu_sv", name: "Sinh Viên Kiểm Thử", role: "student" as const },
  { username: "kiemthu_pdt", name: "Phòng Đào Tạo Kiểm Thử", role: "admin" as const },
];

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✔" : "✘"} ${name}${detail ? ` — ${detail}` : ""}`);
}

async function get(path: string, cookie?: string) {
  const res = await fetch(`${APP}${path}`, { redirect: "manual", headers: cookie ? { cookie } : {} });
  const body = res.status === 200 ? await res.text() : "";
  return { status: res.status, location: res.headers.get("location") ?? "", body };
}

async function login(username: string): Promise<{ all: string; tokenOnly: string }> {
  // T6.02: đăng nhập qua backend FastAPI (khóa nội bộ) — xem scripts/lib/api-login.ts
  const res = await apiLogin(username, PASSWORD);
  if (!res.ok) throw new Error(`Đăng nhập ${username} thất bại: HTTP ${res.status} ${res.code ?? ""}`);
  // tokenOnly: bỏ cookie vai trò → proxy không biết role, chỉ còn lớp kiểm tra thật ở page chặn
  return { all: res.cookie, tokenOnly: res.tokenOnly };
}

/** redirect() trong luồng streaming (sau <Suspense>) không đổi được status → Next chèn chỉ thị chuyển hướng vào HTML. */
const streamedRedirectTo = (body: string, path: string) =>
  body.includes(`NEXT_REDIRECT`) && body.includes(path);

async function main() {
  testkit("accounts-create", JSON.stringify(ACCOUNTS), PASSWORD); // còn sót từ lần trước → testkit xóa trước

  try {
    console.log("1. Chưa đăng nhập");
    const anon = await get("/sinh-vien/dang-ky-hoc-phan?hk=2");
    check("Proxy chuyển /dang-nhap kèm next", anon.status === 307 && anon.location.includes("/dang-nhap?next=%2Fsinh-vien%2Fdang-ky-hoc-phan%3Fhk%3D2"), `${anon.status} ${anon.location}`);
    const publicPage = await get("/");
    check("Trang công khai vẫn vào được", publicPage.status === 200);

    console.log("\n2. Sinh viên đăng nhập");
    const sv = await login("kiemthu_sv");
    const home = await get("/sinh-vien", sv.all);
    check("Vào /sinh-vien → 200, thấy tên", home.status === 200 && home.body.includes("Sinh Viên Kiểm Thử"), String(home.status));
    const toAdmin = await get("/quan-tri", sv.all);
    check("Vào /quan-tri → proxy đẩy về /sinh-vien", toAdmin.status === 307 && toAdmin.location.endsWith("/sinh-vien"), `${toAdmin.status} ${toAdmin.location}`);
    const toLogin = await get("/dang-nhap", sv.all);
    check("Mở /dang-nhap khi đã đăng nhập → về /sinh-vien", toLogin.status === 307 && toLogin.location.endsWith("/sinh-vien"), `${toLogin.status} ${toLogin.location}`);

    console.log("\n3. Proxy bị qua mặt (không có cookie vai trò) → page vẫn chặn");
    const bypass = await get("/quan-tri", sv.tokenOnly);
    check("Proxy cho qua (không biết role)", bypass.status === 200, String(bypass.status));
    check("Không lộ nội dung khu quản trị (page gọi requirePageUser)", !bypass.body.includes(ADMIN_PAGE_MARKER));
    check("Chuyển hướng về /sinh-vien", streamedRedirectTo(bypass.body, "/sinh-vien"));

    console.log("\n4. Cookie phiên giả mạo");
    // Token giả + cookie vai trò giả "admin" → proxy cho qua, page hỏi backend → không có phiên → đăng nhập
    const forged = await get("/quan-tri", "lt_session=gia-mao.chu-ky-sai; lt_role=admin");
    check("Không lộ nội dung", forged.status !== 200 || !forged.body.includes(ADMIN_PAGE_MARKER));
    check("Chuyển về đăng nhập", forged.status === 307 || streamedRedirectTo(forged.body, "/dang-nhap"), String(forged.status));
    // Phiên chết (thu hồi/giả) nhưng còn cookie vai trò → /dang-nhap PHẢI mở được + xóa cookie cũ.
    // Nếu proxy chỉ tin cookie vai trò: /dang-nhap → /sinh-vien → /dang-nhap… (vòng chuyển hướng).
    const dead = await fetch(`${APP}/dang-nhap`, { redirect: "manual", headers: { cookie: "lt_session=da-bi-thu-hoi; lt_role=student" } });
    const cleared = dead.headers.getSetCookie().some((c) => c.startsWith("lt_session=;") || /^lt_session=[^;]*;.*(Max-Age=0|Expires=Thu, 01 Jan 1970)/i.test(c));
    check("Phiên chết + cookie vai trò → /dang-nhap mở được (không vòng chuyển hướng)", dead.status === 200, String(dead.status));
    check("…và proxy xóa cookie phiên cũ", cleared, dead.headers.getSetCookie().join(" | "));

    // Cookie vai trò bị sửa/cũ (SV thật nhưng lt_role=admin) mở khu SV → proxy hỏi backend, cho vào + sửa lại lt_role.
    // Nếu proxy chỉ tin cookie: /sinh-vien → /quan-tri → (page) /sinh-vien → … vòng chuyển hướng.
    const tampered = await fetch(`${APP}/sinh-vien`, { redirect: "manual", headers: { cookie: `${sv.tokenOnly}; lt_role=admin` } });
    const fixedRole = tampered.headers.getSetCookie().some((c) => c.startsWith("lt_role=student"));
    check("lt_role bị sửa (admin) nhưng phiên là SV → vào /sinh-vien được, không vòng", tampered.status === 200, String(tampered.status));
    check("…và proxy ghi lại lt_role=student", fixedRole, tampered.headers.getSetCookie().join(" | "));

    console.log("\n5. Phòng Đào tạo đăng nhập");
    const pdt = await login("kiemthu_pdt");
    const admin = await get("/quan-tri", pdt.all);
    check("Vào /quan-tri → 200", admin.status === 200 && admin.body.includes(ADMIN_PAGE_MARKER), String(admin.status));
    const toStudent = await get("/sinh-vien", pdt.all);
    check("Vào /sinh-vien → về /quan-tri", toStudent.status === 307 && toStudent.location.endsWith("/quan-tri"), `${toStudent.status} ${toStudent.location}`);

    // Gđ 10: trang Trợ lý AI — cùng luật như mọi trang khu vực (requirePageUser ở dòng đầu)
    console.log("\n5b. Trang Trợ lý AI");
    const aiAnon = await get("/sinh-vien/tro-ly");
    check("Chưa đăng nhập → /dang-nhap", aiAnon.status === 307 && aiAnon.location.includes("/dang-nhap"), `${aiAnon.status} ${aiAnon.location}`);
    const aiPdt = await get("/sinh-vien/tro-ly", pdt.tokenOnly);
    check(
      "PĐT (không cookie vai trò, vượt proxy) → chuyển hướng, KHÔNG lộ nội dung trang Trợ lý",
      !aiPdt.body.includes("Trò chuyện với Trợ lý AI") && !aiPdt.body.includes("Trước khi bắt đầu") && (aiPdt.status === 307 || streamedRedirectTo(aiPdt.body, "/quan-tri")),
      String(aiPdt.status),
    );

    // Gđ 11 (T11.02): tải dữ liệu của tôi — vượt proxy (không cookie vai trò) vẫn bị route handler chặn
    console.log("\n5c. Tải dữ liệu của tôi");
    const exportAs = (cookie?: string) =>
      fetch(`${APP}/sinh-vien/tai-khoan/du-lieu`, { method: "POST", redirect: "manual", headers: { origin: APP, ...(cookie ? { cookie } : {}) } });
    const exAnon = await exportAs();
    check("Chưa đăng nhập → chuyển hướng, không có tệp", exAnon.status >= 300 && exAnon.status < 400, String(exAnon.status));
    const exPdt = await exportAs(pdt.tokenOnly);
    check("PĐT vượt proxy → 403 chữ, không JSON", exPdt.status === 403 && !(exPdt.headers.get("content-type") ?? "").includes("json"), String(exPdt.status));

    // Chuyển từ check-admin.ts / check-courses.ts (phần HTTP) khi 2 script đó được thay bằng pytest ở T6.05:
    // searchParams rác (người dùng sửa URL) phải về mặc định (Zod `.catch`) chứ không làm trang lỗi
    console.log("\n6. Trang quản trị chịu được tham số URL rác");
    const junkPages = [
      "/quan-tri/hoc-phan?page=abc&pageSize=-5&q=%5B(.*",
      "/quan-tri/hoc-ky?page=0&pageSize=99999",
      "/quan-tri/lop-hoc-phan?semesterId=khong-phai-id&page=-1",
      "/quan-tri/dot-dang-ky?semesterId=%2E%2E&pageSize=abc",
      "/quan-tri/tin-tuc?category=khong-co&page=x",
      "/quan-tri/nguoi-dung?vai-tro=hacker&page=%00",
    ];
    for (const p of junkPages) {
      const r = await get(p, pdt.all);
      check(`${p.split("?")[0]} với tham số rác → 200`, r.status === 200 && !r.body.includes("Không tải được trang"), String(r.status));
    }
    const empty = await get("/quan-tri/hoc-phan?q=zzz-khong-co-hoc-phan-nao", pdt.all);
    check("Tìm không thấy học phần → trạng thái rỗng", empty.body.includes("Không tìm thấy học phần"));
  } finally {
    testkit("accounts-delete", ...ACCOUNTS.map((a) => a.username)); // + phiên + khóa tạm
    console.log("\nĐã xóa tài khoản kiểm thử.");
  }
  console.log(`Kết quả: ${passed} đạt, ${failed} lỗi`);
  if (failed) process.exitCode = 1;
}

main()
  .catch((e: unknown) => {
    console.error("✘ Lỗi:", e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => process.exit());
