import { NEWS_CATEGORIES } from "@/lib/news-categories";

/**
 * Menu khu vực CÔNG KHAI — một nguồn dùng chung cho header desktop và menu mobile.
 * Giữ nhóm menu quen thuộc của trang trường, nhưng mọi mục trỏ về trang NỘI BỘ của Ntt.site
 * (sitemap: docs/DESIGN.md mục 5). Liên kết ra website khác nằm ở footer.
 */
export type PublicNavItem = {
  label: string;
  href: string;
  /** mô tả ngắn trong menu con / menu mobile */
  description?: string;
  children?: { label: string; href: string }[];
};

export const PUBLIC_NAV: PublicNavItem[] = [
  { label: "Trang chủ", href: "/" },
  {
    label: "Thông báo",
    href: "/thong-bao",
    children: [
      { label: "Tất cả thông báo", href: "/thong-bao" },
      ...NEWS_CATEGORIES.map((c) => ({ label: c.name, href: `/thong-bao/${c.slug}` })),
    ],
  },
  { label: "Chương trình đào tạo", href: "/chuong-trinh-dao-tao" },
  { label: "Văn bản, quy định", href: "/van-ban-quy-dinh" },
  { label: "Khoa/Viện", href: "/khoa-vien" },
  { label: "Hướng dẫn", href: "/huong-dan" },
  { label: "Giới thiệu", href: "/gioi-thieu" },
];

/** Mục đang chọn: "/" chỉ khớp chính nó; mục khác khớp cả trang con. */
export function isNavActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}
