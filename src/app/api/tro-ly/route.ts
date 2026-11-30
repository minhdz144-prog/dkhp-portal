import { requireRole } from "@/lib/auth-guard";
import { apiStream, BACKEND_TIMEOUT, BACKEND_UNAVAILABLE } from "@/lib/api/server";
import { sameOrigin } from "@/lib/same-origin";
import { getAssistantStatus } from "@/server/services/assistant.service";
import { assistantAskSchema } from "@/validations/assistant";

/**
 * Cầu nối LUỒNG của Trợ lý AI (Gđ 10): trình duyệt → đây → FastAPI `/me/assistant/messages` (NDJSON).
 *
 * KHÔNG dùng Server Action cho luồng: client chạy Server Action lần lượt → 1 câu trả lời đang chảy chặn MỌI action khác
 * của trang. Route handler KHÔNG có kiểm tra Origin tự động như Server Action → tự kiểm (chống CSRF): Origin phải là
 * chính site này. Nằm NGOÀI `/sinh-vien` → proxy không chuyển hướng 307 sang trang HTML khi phiên hết hạn (trả JSON 401).
 *
 * - POST: requireRole("student") → Origin → content-type JSON → Zod → chuyển tiếp luồng (`apiStream`, kèm khóa nội bộ +
 *   cookie phiên). Backend từ chối TRƯỚC khi mở luồng (chưa đồng ý, hết lượt, đang bận…) → JSON `{ok:false}` cùng mã HTTP.
 * - GET: trạng thái (bật/tắt, đồng ý, lượt hôm nay) cho mini-chat — trình duyệt không có đường đọc nào khác.
 */

export const maxDuration = 60;

const NO_STORE = "private, no-store";

function json(body: unknown, status: number) {
  return Response.json(body, { status, headers: { "cache-control": NO_STORE } });
}

function guardStatus(code: string | undefined) {
  return code === "UNAUTHENTICATED" ? 401 : 403;
}

export async function POST(request: Request) {
  const guard = await requireRole("student");
  if (!guard.ok) return json({ ok: false, error: guard.error, code: guard.code }, guardStatus(guard.code));
  if (!sameOrigin(request)) return json({ ok: false, error: "Yêu cầu không hợp lệ.", code: "FORBIDDEN" }, 403);
  if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) {
    return json({ ok: false, error: "Định dạng dữ liệu không hỗ trợ.", code: "UNSUPPORTED_MEDIA_TYPE" }, 415);
  }
  const parsed = assistantAskSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return json({ ok: false, error: parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ.", code: "VALIDATION" }, 422);
  }

  const upstream = await apiStream("/me/assistant/messages", parsed.data, request.signal);
  if (upstream.kind === "timeout") return json({ ok: false, error: BACKEND_TIMEOUT, code: "BACKEND_TIMEOUT" }, 504);
  if (upstream.kind === "unreachable") return json({ ok: false, error: BACKEND_UNAVAILABLE, code: "BACKEND_UNAVAILABLE" }, 503);
  if (upstream.contentType.startsWith("application/x-ndjson") && upstream.body) {
    return new Response(upstream.body, {
      status: 200,
      headers: {
        "content-type": "application/x-ndjson; charset=utf-8",
        "cache-control": "private, no-store, no-transform",
        "x-accel-buffering": "no",
      },
    });
  }
  const body = (await upstream.json()) as { ok?: boolean; error?: string; code?: string; retryAfter?: number } | null;
  return json(
    { ok: false, error: body?.error ?? `Máy chủ trả lỗi ${upstream.status}.`, code: body?.code ?? "HTTP_ERROR", retryAfter: body?.retryAfter },
    upstream.status >= 400 ? upstream.status : 502,
  );
}

export async function GET() {
  const guard = await requireRole("student");
  if (!guard.ok) return json({ ok: false, error: guard.error, code: guard.code }, guardStatus(guard.code));
  const status = await getAssistantStatus();
  if (!status.ok) return json(status, 503);
  return json(status, 200);
}
