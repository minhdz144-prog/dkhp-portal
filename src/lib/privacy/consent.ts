import { COOKIE_REGISTRY } from "@/lib/privacy/registry";

/**
 * BẢN GHI ĐỒNG Ý COOKIE (Giai đoạn 9, T9.01) — hàm thuần, dùng chung cho store phía trình duyệt, script đầu trang
 * (sáng/tối) và E2E.
 *
 * `ntt.consent` = JSON `{ v: 1, prefs: boolean, at: ISO }`:
 *   - `prefs` = cho phép nhóm "Ghi nhớ tùy chọn" (sáng/tối, gợi ý đã xem);
 *   - thiếu / hỏng / sai phiên bản → `null` = CHƯA QUYẾT (hỏi lại khi chính sách đổi — tăng `CONSENT_VERSION`).
 * Im lặng ≠ đồng ý: chỉ `{ prefs: true }` mới cho ghi nhớ tùy chọn.
 */

export const CONSENT_VERSION = 1;

export type ConsentState = { v: typeof CONSENT_VERSION; prefs: boolean; at: string };
/** `"unknown"` = máy chủ / chưa hydrate (chưa đọc được trình duyệt) · `null` = chưa quyết · còn lại = đã quyết. */
export type ConsentSnapshot = "unknown" | ConsentState | null;

/** Khóa nhóm "Ghi nhớ tùy chọn" — xóa khi từ chối / rút lại (lọc từ danh mục, không liệt kê tay). */
export const PREFS_KEYS: readonly string[] = Object.freeze(
  COOKIE_REGISTRY.filter((e) => e.category === "prefs" && e.kind === "localStorage").map((e) => e.name),
);

/** Giá trị thô trong localStorage → bản ghi hợp lệ hoặc `null` (không bao giờ ném lỗi). */
export function parseConsent(raw: string | null | undefined): ConsentState | null {
  if (!raw) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
  const { v, prefs, at } = data as { v?: unknown; prefs?: unknown; at?: unknown };
  if (v !== CONSENT_VERSION || typeof prefs !== "boolean" || typeof at !== "string") return null;
  return { v: CONSENT_VERSION, prefs, at };
}

export function serializeConsent(prefs: boolean, now: Date = new Date()): string {
  return JSON.stringify({ v: CONSENT_VERSION, prefs, at: now.toISOString() });
}

export function isDecided(snapshot: ConsentSnapshot): snapshot is ConsentState {
  return snapshot !== null && snapshot !== "unknown";
}

export function prefsAllowed(snapshot: ConsentSnapshot): boolean {
  return isDecided(snapshot) && snapshot.prefs;
}
