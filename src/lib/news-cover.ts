/**
 * Màu nhãn chuyên mục tin. Gđ 16 (T16.03): bìa chữ "Văn bản số …" (`NewsCover`, Design v2 T5.01) đã GỠ — tin dùng ảnh
 * chuyên mục (`src/lib/public-images.ts`); chỉ còn ánh xạ màu tuyến cho chấm nhãn chuyên mục.
 */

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
