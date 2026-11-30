/**
 * Hàm THUẦN của trình phát video hướng dẫn (Giai đoạn 8) — không phụ thuộc DOM, unit test được.
 */

export type GuideChapter = { id: string; t: number };

/** Một bản video (máy tính hoặc điện thoại) — số liệu do bộ quay đo trên chính tệp (`timeline.json`). */
export type GuideMedia = {
  /** Tên tệp không đuôi, vd. "dang-ky-hoc-phan-may" → /media/huong-dan/dang-ky-hoc-phan-may.webm|jpg */
  file: string;
  duration: number;
  seekableEnd: number;
  bytes: number;
  hash: string;
  width: number;
  height: number;
  chapters: GuideChapter[];
};

export const MEDIA_BASE = "/media/huong-dan";

/** Đường dẫn tệp kèm `?v=<hash>` — đổi video thì URL đổi (bộ nhớ đệm 7 ngày không giữ bản cũ). */
export function mediaSrc(media: Pick<GuideMedia, "file" | "hash">, kind: "webm" | "jpg"): string {
  return `${MEDIA_BASE}/${media.file}.${kind}?v=${media.hash}`;
}

/** Bước đang phát tại giây `t`: chỉ số mốc cuối cùng ≤ t; −1 khi chưa tới bước 1. Mốc phải tăng dần. */
export function stepIndexAt(chapters: readonly GuideChapter[], t: number): number {
  let index = -1;
  for (let i = 0; i < chapters.length; i++) {
    if (chapters[i].t <= t + 1e-6) index = i;
    else break;
  }
  return index;
}

/** Chức năng kế tiếp (vòng lại đầu); id lạ → chức năng đầu. */
export function nextFeatureId(ids: readonly string[], id: string): string {
  if (ids.length === 0) return id;
  const i = ids.indexOf(id);
  return ids[(i + 1) % ids.length] ?? ids[0];
}

/** `#hang-cho` → "hang-cho" nếu là id có thật; còn lại → null (không đưa chuỗi lạ từ URL vào giao diện). */
export function featureIdFromHash(hash: string, ids: readonly string[]): string | null {
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  let id: string;
  try {
    id = decodeURIComponent(raw);
  } catch {
    return null;
  }
  return ids.includes(id) ? id : null;
}
