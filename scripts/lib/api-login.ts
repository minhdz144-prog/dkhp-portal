/**
 * Đăng nhập cho SCRIPT kiểm thử HTTP (T6.02): gọi thẳng backend FastAPI `POST /auth/login` kèm khóa nội bộ
 * (giống server Next làm), rồi trả cookie để gửi tới Next như trình duyệt thật.
 *
 * Trình duyệt KHÔNG làm được việc này (không có `INTERNAL_API_KEY`) — đúng thiết kế: người dùng chỉ đăng nhập qua form
 * của Next (Server Action). Script là công cụ kiểm thử tin cậy nên được phép.
 *
 * Mỗi tiến trình script dùng 1 "IP" riêng (`X-Client-IP`) → các script chạy liên tiếp không ăn chung hạn mức
 * 10 lần/phút (trước T6.02 phải chờ ≥ 1 phút giữa các script).
 */
const API_URL = (process.env.API_URL ?? "http://127.0.0.1:8000").replace(/\/+$/, "");
const SCRIPT_IP = `script-${process.pid}`;

export type ApiLogin = {
  ok: boolean;
  status: number;
  code?: string;
  /** "lt_session=…; lt_role=…" — như cookie trình duyệt có sau khi đăng nhập */
  cookie: string;
  /** chỉ "lt_session=…" — mô phỏng thiếu cookie vai trò (proxy không biết role) */
  tokenOnly: string;
  role?: string;
};

export async function apiLogin(username: string, password: string, clientIp = SCRIPT_IP): Promise<ApiLogin> {
  const res = await fetch(`${API_URL}/auth/login`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-internal-key": process.env.INTERNAL_API_KEY ?? "",
      "x-client-ip": clientIp,
    },
    body: JSON.stringify({ username, password }),
  });
  const body = (await res.json().catch(() => null)) as
    | { ok: true; data: { token: string; user: { role: string } } }
    | { ok: false; code?: string }
    | null;
  if (!body?.ok) return { ok: false, status: res.status, code: body?.code ?? undefined, cookie: "", tokenOnly: "" };
  const tokenOnly = `lt_session=${encodeURIComponent(body.data.token)}`;
  return { ok: true, status: res.status, cookie: `${tokenOnly}; lt_role=${body.data.user.role}`, tokenOnly, role: body.data.user.role };
}

/** Người dùng của phiên theo backend (luôn đọc DB) — null nếu phiên hết hạn / bị thu hồi. */
export async function apiMe(cookie: string): Promise<{ name: string; username: string; role: string } | null> {
  const res = await fetch(`${API_URL}/auth/me`, { headers: { cookie } });
  if (res.status !== 200) return null;
  const body = (await res.json()) as { ok: boolean; data?: { name: string; username: string; role: string } };
  return body.ok && body.data ? body.data : null;
}

/**
 * Đổi mật khẩu bằng đúng API mà `changePasswordAction` gọi. Thành công → backend thu hồi MỌI phiên cũ và cấp phiên
 * mới: trả `cookie` mới (như trình duyệt nhận lại). Lỗi → `code` (vd. INVALID_PASSWORD).
 */
export async function apiChangePassword(cookie: string, currentPassword: string, newPassword: string): Promise<{ code: string; cookie: string }> {
  const res = await fetch(`${API_URL}/auth/change-password`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie, "x-internal-key": process.env.INTERNAL_API_KEY ?? "" },
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  const body = (await res.json().catch(() => null)) as { ok: boolean; code?: string; data?: { token: string } } | null;
  if (!body?.ok || !body.data) return { code: body?.code ?? `HTTP ${res.status}`, cookie: "" };
  return { code: "ok", cookie: `lt_session=${encodeURIComponent(body.data.token)}` };
}

/** Gọi backend như server Next (cookie phiên + khóa nội bộ) → envelope `{ok, data} | {ok:false, error, code}`. */
export async function apiCall<T = unknown>(
  cookie: string,
  method: "GET" | "POST" | "PUT" | "DELETE",
  path: string,
  body?: unknown,
): Promise<{ ok: true; data: T } | { ok: false; error: string; code?: string }> {
  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers: { "content-type": "application/json", cookie, "x-internal-key": process.env.INTERNAL_API_KEY ?? "" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return (await res.json()) as { ok: true; data: T } | { ok: false; error: string; code?: string };
}

/** POST không cần phiên, kèm khóa nội bộ + "IP" riêng (như server Next) — vd. quên mật khẩu (T11.04). */
export async function internalPost(path: string, body: unknown, clientIp = SCRIPT_IP): Promise<Response> {
  return fetch(`${API_URL}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-internal-key": process.env.INTERNAL_API_KEY ?? "", "x-client-ip": clientIp },
    body: JSON.stringify(body),
  });
}

export { API_URL };
