/**
 * TRẠNG THÁI GỢI Ý LẦN ĐẦU (Giai đoạn 8) — hàm thuần, dùng chung cho:
 *   - `FirstVisitHint` (trình duyệt, P4): đọc/ghi `localStorage`;
 *   - bộ quay video (`tests/guide/recorder.ts`) + `tests/e2e/auth.setup.ts`: ghi trạng thái TẮT để video/E2E cũ
 *     không bao giờ thấy gợi ý.
 *
 * MỘT khóa, MỘT lược đồ (red team RT5): `ntt.hints` = JSON `{ v: 1, seen: HintScreen[], off: boolean }`.
 * Mọi giá trị lạ (thiếu, hỏng JSON, phiên bản khác, kiểu sai) → trạng thái mặc định "chưa xem gì, đang bật".
 */

export const HINTS_KEY = "ntt.hints";

/** 4 màn có gợi ý lần đầu. */
export const HINT_SCREENS = ["dang-ky-hoc-phan", "thoi-khoa-bieu", "nhap-diem", "dot-dang-ky"] as const;
export type HintScreen = (typeof HINT_SCREENS)[number];

export type HintsState = { v: 1; seen: HintScreen[]; off: boolean };

export const DEFAULT_HINTS_STATE: HintsState = Object.freeze({ v: 1, seen: [], off: false }) as HintsState;

/** Trạng thái "tắt mọi gợi ý" — E2E cũ + video quay ghi giá trị này (KHÔNG ghi "1"). */
export const HINTS_OFF_STATE: HintsState = Object.freeze({ v: 1, seen: [], off: true }) as HintsState;

function isHintScreen(value: unknown): value is HintScreen {
  return typeof value === "string" && (HINT_SCREENS as readonly string[]).includes(value);
}

/** Đọc giá trị thô trong localStorage → trạng thái hợp lệ (không bao giờ ném lỗi). */
export function parseHints(raw: string | null | undefined): HintsState {
  if (!raw) return { ...DEFAULT_HINTS_STATE, seen: [] };
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ...DEFAULT_HINTS_STATE, seen: [] };
  }
  if (typeof data !== "object" || data === null || (data as { v?: unknown }).v !== 1) return { ...DEFAULT_HINTS_STATE, seen: [] };
  const { seen, off } = data as { seen?: unknown; off?: unknown };
  const list = Array.isArray(seen) ? seen.filter(isHintScreen) : [];
  return { v: 1, seen: [...new Set(list)], off: off === true };
}

export function serializeHints(state: HintsState): string {
  return JSON.stringify({ v: 1, seen: [...new Set(state.seen)], off: state.off });
}

/** Đánh dấu đã xem 1 màn (không trùng, không đổi `off`). */
export function markSeen(state: HintsState, screen: HintScreen): HintsState {
  return state.seen.includes(screen) ? state : { ...state, seen: [...state.seen, screen] };
}
