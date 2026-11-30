/** Chuyên mục thông báo — dùng chung cho model News, URL `/thong-bao/[chuyenMuc]` và menu. */
export const NEWS_CATEGORIES = [
  { slug: "dao-tao", name: "Đào tạo" },
  { slug: "lich-hoc-lich-thi", name: "Lịch học, lịch thi" },
  { slug: "tan-sinh-vien", name: "Tân sinh viên" },
  { slug: "hoc-phi", name: "Học phí" },
  { slug: "hoc-vu", name: "Học vụ" },
  { slug: "tot-nghiep", name: "Tốt nghiệp" },
  { slug: "cong-tac-sinh-vien", name: "Công tác sinh viên" },
  { slug: "tuyen-sinh", name: "Tuyển sinh" },
] as const;

export type NewsCategorySlug = (typeof NEWS_CATEGORIES)[number]["slug"];

export const NEWS_CATEGORY_SLUGS = NEWS_CATEGORIES.map((c) => c.slug) as NewsCategorySlug[];

export function newsCategoryName(slug: string): string {
  return NEWS_CATEGORIES.find((c) => c.slug === slug)?.name ?? slug;
}
