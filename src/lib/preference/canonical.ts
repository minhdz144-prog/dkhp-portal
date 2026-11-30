/**
 * JSON CHUẨN HÓA + băm cho bốc thăm nguyện vọng (Gđ 12) — bản TS của `backend/app/allocation/{canonical,lottery}.py`.
 * SV tự kiểm bốc thăm NGAY TRÊN TRÌNH DUYỆT (`crypto.subtle`, 0 thư viện) → phải ra ĐÚNG từng ký tự như Python:
 * khóa object sắp tăng dần, không khoảng trắng, giữ nguyên chữ Unicode. Đối chiếu bằng bộ vector dùng chung
 * `backend/tests/fixtures/allocation/lottery-vectors.json` (`tests/unit/preference-canonical.test.ts`).
 */

export const LABEL = "NTT-NV/1";

export type Prefs = {
  avoidEarly: boolean;
  avoidEvening: boolean;
  compactDays: boolean;
  freeDay: number | null;
  minimizeGaps: boolean;
};

export type WishCourse = { courseId: string; sectionIds: string[] };

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** `json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False)` — dữ liệu chỉ gồm id hex, bool, số nguyên, null. */
export function canonicalJson(value: Json): string {
  if (value === null || typeof value !== "object") {
    if (typeof value === "number" && !Number.isFinite(value)) throw new Error("NaN/Infinity không được băm");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(",")}}`;
}

/** Nguyện vọng chuẩn hóa: học phần GIỮ thứ tự ưu tiên; lớp chấp nhận là TẬP (sắp + bỏ trùng); sở thích đúng 5 khóa. */
export function wishCanonical(courses: WishCourse[], prefs: Prefs): string {
  return canonicalJson({
    courses: courses.map((c) => ({ courseId: c.courseId, sectionIds: [...new Set(c.sectionIds)].sort() })),
    prefs: {
      avoidEarly: Boolean(prefs.avoidEarly),
      avoidEvening: Boolean(prefs.avoidEvening),
      compactDays: Boolean(prefs.compactDays),
      freeDay: prefs.freeDay ?? null,
      minimizeGaps: Boolean(prefs.minimizeGaps),
    },
  });
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const commitmentOf = (secret: string) => sha256Hex(`${LABEL}/commit|${secret}`);
export const receiptOf = (nonce: string, periodId: string, commitment: string, wish: string) =>
  sha256Hex(`${LABEL}/receipt|${nonce}|${periodId}|${commitment}|${wish}`);
/** Dấu vân tay danh sách đã chốt — so theo mã UTF-16 như `sorted()` của Python trên chuỗi hex (cùng thứ tự). */
export const beaconOf = (receipts: string[]) => sha256Hex(`${LABEL}/beacon|${[...receipts].sort().join("\n")}`);
export const seedOf = (secret: string, beacon: string, randomness: string) => sha256Hex(`${LABEL}/seed|${secret}|${beacon}|${randomness}`);
export const tokenOf = (seed: string, receipt: string) => sha256Hex(`${LABEL}/token|${seed}|${receipt}`);
