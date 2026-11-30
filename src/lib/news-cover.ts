/**
 * Ảnh bìa chữ cho tin không có ảnh (Design v2, T5.01) — thay icon "ảnh vỡ".
 * Lấy thông tin có thật trong tin: số hiệu văn bản ("357/TB-NTT"), nếu không có thì ngày đăng.
 */

/** Số hiệu văn bản trong câu "…thông báo số 357/TB-NTT ngày…" → "357/TB-NTT". Không có → null. */
export function extractDocNumber(text: string | null | undefined): string | null {
  if (!text) return null;
  const m = /số\s+(\d{1,5}\/[A-ZĐ0-9]+(?:-[A-ZĐ0-9]+)*)/iu.exec(text);
  return m ? m[1].toUpperCase() : null;
}

/** Màu tuyến theo chuyên mục (4 màu `--line-1..4`, lặp lại có chủ đích để mỗi màu mang 1 nhóm nghĩa). */
const CATEGORY_LINE: Record<string, 1 | 2 | 3 | 4> = {
  "dao-tao": 1,
  "hoc-vu": 1,
  "lich-hoc-lich-thi": 4,
  "tan-sinh-vien": 4,
  "hoc-phi": 3,
  "cong-tac-sinh-vien": 3,
  "tot-nghiep": 2,
  "tuyen-sinh": 2,
};

export function categoryLine(slug: string): 1 | 2 | 3 | 4 {
  return CATEGORY_LINE[slug] ?? 1;
}
