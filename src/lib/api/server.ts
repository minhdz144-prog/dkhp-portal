import { cookies, headers } from "next/headers";
import { SESSION_COOKIE } from "@/lib/session-cookies";
import type { ServiceResult } from "@/types/result";

/**
 * Cầu nối server Next ↔ backend FastAPI (Giai đoạn 6). CHỈ dùng ở server (Server Component, Server Action,
 * route handler) — trình duyệt không bao giờ gọi các hàm này.
 *
 * - Mọi yêu cầu kèm `X-Internal-Key` (bí mật chỉ server Next biết) → FastAPI chỉ nhận thao tác GHI từ đây.
 * - `auth: true` (mặc định): chuyển tiếp cookie phiên `lt_session` + IP thật của người dùng (`X-Client-IP`).
 * - `auth: false`: KHÔNG đụng `cookies()`/`headers()` → dùng được bên trong hàm `'use cache'` (cổng công khai).
 * - Backend trả envelope `{ok, data} | {ok:false, error, code}` giống `ServiceResult` → giữ nguyên kiểu cho UI.
 */

export { ROLE_COOKIE, SESSION_COOKIE } from "@/lib/session-cookies";

const API_URL = (process.env.API_URL ?? "http://127.0.0.1:8000").replace(/\/+$/, "");
const READ_TIMEOUT_MS = 20_000;
// Ghi dài hơn: lúc tranh chấp chỗ (200 SV/50 chỗ) một lượt đăng ký từng mất tới ~43 s (docs/kiem-thu-tai.md).
// Hết giờ KHÔNG có nghĩa là thất bại — FastAPI vẫn có thể đã ghi xong → báo "chưa rõ kết quả".
const WRITE_TIMEOUT_MS = 60_000;

export const BACKEND_UNAVAILABLE = "Không kết nối được máy chủ. Vui lòng thử lại sau ít phút.";
export const BACKEND_TIMEOUT = "Máy chủ phản hồi chậm, chưa rõ thao tác đã thực hiện hay chưa. Vui lòng tải lại trang để kiểm tra.";

if (!process.env.INTERNAL_API_KEY && process.env.NODE_ENV === "production") {
  // Thiếu khóa → mọi thao tác ghi bị FastAPI từ chối 403 (khó hiểu nếu không có dòng log này)
  console.error("[api] Thiếu biến môi trường INTERNAL_API_KEY — mọi thao tác ghi sẽ bị backend từ chối.");
}

/** Lỗi khi gọi API đọc (dùng cho hàm trả thẳng dữ liệu, không phải ServiceResult) → `error.tsx` hiển thị. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export type Query = Record<string, string | number | boolean | null | undefined>;

type RequestOptions = { auth?: boolean; query?: Query };

/** IP thật của người dùng từ header của request hiện tại (Vercel/proxy đặt `x-forwarded-for`). */
export function clientIpFrom(h: Headers): string | null {
  const forwarded = h.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || h.get("x-real-ip")?.trim() || null;
}

/**
 * 1 đoạn đường dẫn từ dữ liệu người dùng (id, slug…). `new URL` CHUẨN HÓA đoạn "." / ".." (encodeURIComponent không mã hóa dấu chấm) →
 * `/lecturer/sections/.` thành `/lecturer/sections/` = route DANH SÁCH (review T6.04). Đoạn rỗng/chấm → "_"
 * (không phải id/slug hợp lệ nào) → backend trả NOT_FOUND như mọi id sai.
 */
export function seg(value: string): string {
  const v = value.trim();
  return v === "" || /^(\.|%2e){1,2}$/i.test(v) ? "_" : encodeURIComponent(v);
}

function buildUrl(path: string, query?: Query): string {
  const url = new URL(`${API_URL}${path.startsWith("/") ? path : `/${path}`}`);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, String(value));
  }
  return url.toString();
}

async function buildHeaders(auth: boolean, json: boolean): Promise<Headers> {
  const h = new Headers({ accept: "application/json" });
  if (json) h.set("content-type", "application/json");
  const key = process.env.INTERNAL_API_KEY;
  if (key) h.set("x-internal-key", key);
  if (auth) {
    const [jar, incoming] = await Promise.all([cookies(), headers()]);
    const token = jar.get(SESSION_COOKIE)?.value;
    if (token) h.set("cookie", `${SESSION_COOKIE}=${encodeURIComponent(token)}`);
    const ip = clientIpFrom(incoming);
    if (ip) h.set("x-client-ip", ip);
  }
  return h;
}

type Envelope<T> = { ok: true; data: T } | { ok: false; error: string; code?: string | null };
type Outcome<T> = { kind: "response"; status: number; body: Envelope<T> | null } | { kind: "timeout" } | { kind: "unreachable" };

/**
 * Gọi FastAPI. ⚠ `buildHeaders` (đọc cookies()/headers()) chạy NGOÀI try: lỗi nội bộ của Next (vd. gọi cookies()
 * trong `'use cache'`, tín hiệu prerender) phải nổi lên nguyên vẹn, không bị đổi thành "mất kết nối máy chủ".
 */
async function request<T>(method: string, path: string, body: unknown, opts: RequestOptions, timeoutMs: number): Promise<Outcome<T>> {
  const headers = await buildHeaders(opts.auth ?? true, body !== undefined);
  let res: Response;
  try {
    res = await fetch(buildUrl(path, opts.query), {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
      // Không đi theo chuyển hướng: backend không bao giờ chuyển hướng hợp lệ → 3xx = lỗi, không âm thầm đọc route khác
      redirect: "manual",
    });
  } catch (error) {
    return error instanceof DOMException && error.name === "TimeoutError" ? { kind: "timeout" } : { kind: "unreachable" };
  }
  const parsed = (await res.json().catch(() => null)) as Envelope<T> | null;
  return { kind: "response", status: res.status, body: parsed && typeof parsed === "object" && "ok" in parsed ? parsed : null };
}

/** Đọc dữ liệu; lỗi bất kỳ (kể cả 404) → ném `ApiError`. */
export async function apiGet<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const out = await request<T>("GET", path, undefined, opts, READ_TIMEOUT_MS);
  if (out.kind !== "response") throw new ApiError(503, "BACKEND_UNAVAILABLE", BACKEND_UNAVAILABLE);
  const { status, body } = out;
  if (body?.ok) return body.data;
  throw new ApiError(status, body?.code ?? "HTTP_ERROR", body && !body.ok ? body.error : `Máy chủ trả lỗi ${status}.`);
}

/**
 * Như `apiGet` nhưng dữ liệu không tồn tại (mã `NOT_FOUND` của service) → `null` — hàm TS gốc trả `T | null`,
 * vd. lớp của GV khác → null (chống IDOR). Sai đường dẫn (`ROUTE_NOT_FOUND`) vẫn ném lỗi để lộ bug sớm.
 */
export async function apiGetOrNull<T>(path: string, opts: RequestOptions = {}): Promise<T | null> {
  try {
    return await apiGet<T>(path, opts);
  } catch (error) {
    if (error instanceof ApiError && error.code === "NOT_FOUND") return null;
    throw error;
  }
}

/** Ghi dữ liệu → luôn trả `ServiceResult` (không ném lỗi ra UI — CLAUDE.md mục 5). */
export async function apiSend<T>(
  method: "POST" | "PUT" | "PATCH" | "DELETE",
  path: string,
  body?: unknown,
  opts: RequestOptions = {},
): Promise<ServiceResult<T>> {
  const out = await request<T>(method, path, body ?? {}, opts, WRITE_TIMEOUT_MS);
  if (out.kind === "timeout") return { ok: false, error: BACKEND_TIMEOUT, code: "BACKEND_TIMEOUT" };
  if (out.kind === "unreachable") return { ok: false, error: BACKEND_UNAVAILABLE, code: "BACKEND_UNAVAILABLE" };
  const envelope = out.body;
  if (envelope) return envelope.ok ? { ok: true, data: envelope.data } : { ok: false, error: envelope.error, code: envelope.code ?? undefined };
  return { ok: false, error: `Máy chủ trả lỗi ${out.status}. Vui lòng thử lại.`, code: "HTTP_ERROR" };
}

/** Hạn tổng của 1 luồng Trợ lý AI (backend tự dừng ở 45 s; < `maxDuration` 60 s của route handler). */
const STREAM_TIMEOUT_MS = 55_000;

export type StreamOutcome =
  | { kind: "response"; status: number; contentType: string; body: ReadableStream<Uint8Array> | null; json: () => Promise<unknown> }
  | { kind: "timeout" }
  | { kind: "unreachable" };

/**
 * Gọi API trả LUỒNG (NDJSON) — Trợ lý AI (Gđ 10). Như `request` nhưng KHÔNG đọc `res.json()`: trả nguyên `body`
 * để route handler chuyển tiếp từng mảnh cho trình duyệt. `signal` = tín hiệu của request trình duyệt → bấm Dừng / đóng
 * tab hủy cả lượt gọi backend (backend nhận ngắt kết nối → lưu "đã dừng" + nhả khóa) + hạn tổng 55 s.
 * PHẢI nằm ở tệp này: dùng `buildHeaders` (khóa nội bộ + cookie phiên + IP) — hàm riêng của tệp.
 */
export async function apiStream(path: string, body: unknown, signal: AbortSignal): Promise<StreamOutcome> {
  const headers = await buildHeaders(true, true);
  headers.set("accept", "application/x-ndjson");
  let res: Response;
  try {
    res = await fetch(buildUrl(path), {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.any([signal, AbortSignal.timeout(STREAM_TIMEOUT_MS)]),
      redirect: "manual",
    });
  } catch (error) {
    return error instanceof DOMException && error.name === "TimeoutError" ? { kind: "timeout" } : { kind: "unreachable" };
  }
  return {
    kind: "response",
    status: res.status,
    contentType: res.headers.get("content-type") ?? "",
    body: res.body,
    json: () => res.json().catch(() => null),
  };
}
