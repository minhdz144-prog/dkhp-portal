import { NextResponse, type NextRequest } from "next/server";
import { areaOfPath, FIRST_PASSWORD_PATH, isRole, ROLE_HOME, type Role } from "@/lib/roles";
import { ROLE_COOKIE, SESSION_COOKIE } from "@/lib/session-cookies";

/**
 * Proxy (Next.js 16, thay cho middleware) — KIỂM TRA LẠC QUAN, chạy trước khi render:
 *  - Vào /sinh-vien, /giang-vien, /quan-tri mà KHÔNG có cookie phiên → /dang-nhap?next=…
 *  - Cookie `lt_role` cho biết SAI khu vực → về khu vực của mình
 *  - Đã đăng nhập mà mở /dang-nhap → về khu vực của mình
 *
 *  - Trang đổi mật khẩu lần đầu (T11.03): chưa đăng nhập → /dang-nhap; không còn cờ → về khu vực của mình. Kiểm ở ĐÂY chứ không
 *    trong trang: trang phải TĨNH HOÀN TOÀN — còn 1 phần động là form tắt JavaScript gửi xong trang trắng (đo trên bản build)
 *
 * Proxy KHÔNG phải lớp bảo mật chính: cookie `lt_role` không ký, có thể giả/cũ. Lớp có thẩm quyền là
 * `requirePageUser` / `requireRole` (src/lib/auth-guard.ts) hỏi backend `GET /auth/me`.
 *
 * Chống VÒNG CHUYỂN HƯỚNG (review bảo mật T6.02): hễ phải dựa vào cookie để đẩy người dùng đi (mở /dang-nhap khi còn
 * cookie, hoặc `lt_role` lệch khu vực) thì hỏi backend vai trò THẬT trước:
 *  - phiên chết → xóa cookie, cho vào trang đăng nhập;
 *  - vai trò thật khác cookie (cookie cũ/bị sửa) → đi theo vai trò thật và GHI LẠI `lt_role`.
 * Chỉ tốn 1 lệnh gọi ở các tình huống hiếm này; điều hướng thường ngày không gọi backend.
 */

const API_URL = (process.env.API_URL ?? "http://127.0.0.1:8000").replace(/\/+$/, "");

type Live = { role: Role; mustChangePassword: boolean };

/** Người dùng thật của phiên: null (phiên chết) | "unknown" (backend không phản hồi — không đoán). */
async function liveUser(token: string): Promise<Live | null | "unknown"> {
  try {
    // GET không cần khóa nội bộ → không gửi (giảm chỗ lộ khóa)
    const res = await fetch(`${API_URL}/auth/me`, {
      headers: { cookie: `${SESSION_COOKIE}=${encodeURIComponent(token)}` },
      signal: AbortSignal.timeout(5_000),
    });
    if (res.status === 401) return null;
    const body = (await res.json().catch(() => null)) as { ok?: boolean; data?: { role?: unknown; mustChangePassword?: unknown } } | null;
    return body?.ok && isRole(body.data?.role) ? { role: body.data.role, mustChangePassword: body.data.mustChangePassword === true } : "unknown";
  } catch {
    return "unknown";
  }
}

/** Nơi người này nên tới: còn cờ đổi mật khẩu → trang đổi mật khẩu lần đầu, không thì khu vực của mình. */
function homeOf(live: Live): string {
  return live.mustChangePassword ? FIRST_PASSWORD_PATH : ROLE_HOME[live.role];
}

function clearSession(res: NextResponse): NextResponse {
  res.cookies.delete(SESSION_COOKIE);
  res.cookies.delete(ROLE_COOKIE);
  return res;
}

function withRole(res: NextResponse, role: Role): NextResponse {
  // Cùng thuộc tính với cookie do signInAction đặt (httpOnly, Lax); hạn dùng do lt_session quyết định
  res.cookies.set(ROLE_COOKIE, role, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/" });
  return res;
}

function toLogin(request: NextRequest, pathname: string, search: string): NextResponse {
  const login = new URL("/dang-nhap", request.url);
  login.searchParams.set("next", `${pathname}${search}`);
  return NextResponse.redirect(login);
}

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  const cookieRole = request.cookies.get(ROLE_COOKIE)?.value;
  const role = isRole(cookieRole) ? cookieRole : null;

  if (pathname === "/dang-nhap") {
    // Chỉ GET: form đăng nhập POST lên chính /dang-nhap (Server Action) — không chen xóa cookie vào phản hồi đó
    if (!token || request.method !== "GET") return NextResponse.next();
    const live = await liveUser(token);
    if (live === null) return clearSession(NextResponse.next());
    if (live === "unknown") return NextResponse.next();
    return withRole(NextResponse.redirect(new URL(homeOf(live), request.url)), live.role);
  }

  if (pathname === FIRST_PASSWORD_PATH) {
    // Chỉ GET: form POST lên chính trang này (Server Action tự kiểm phiên)
    if (request.method !== "GET") return NextResponse.next();
    const live = token ? await liveUser(token) : null;
    if (live === null) return clearSession(NextResponse.redirect(new URL("/dang-nhap", request.url)));
    if (live === "unknown" || live.mustChangePassword) return NextResponse.next();
    return withRole(NextResponse.redirect(new URL(ROLE_HOME[live.role], request.url)), live.role);
  }

  const area = areaOfPath(pathname);
  if (!area) return NextResponse.next();
  if (!token) return toLogin(request, pathname, search);

  if (role && role !== area) {
    const live = await liveUser(token);
    if (live === null) return clearSession(toLogin(request, pathname, search));
    if (live === "unknown") return NextResponse.redirect(new URL(ROLE_HOME[role], request.url));
    // Cookie vai trò sai (cũ/bị sửa) mà phiên thật đúng khu này → cho vào + sửa cookie
    if (live.role === area) return withRole(NextResponse.next(), live.role);
    return withRole(NextResponse.redirect(new URL(homeOf(live), request.url)), live.role);
  }

  // Không có/không đọc được role → cho qua; page sẽ kiểm tra lại với backend (requirePageUser)
  return NextResponse.next();
}

export const config = {
  matcher: ["/sinh-vien/:path*", "/giang-vien/:path*", "/quan-tri/:path*", "/dang-nhap", "/doi-mat-khau-lan-dau"],
};
