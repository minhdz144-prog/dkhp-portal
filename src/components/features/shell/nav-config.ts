import {
  BookOpenCheck,
  BookText,
  Building2,
  CalendarClock,
  CalendarDays,
  CalendarRange,
  GraduationCap,
  LayoutDashboard,
  ListOrdered,
  Megaphone,
  Receipt,
  Route,
  ScrollText,
  Sparkles,
  School,
  UserRound,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { ROLE_HOME, type Role } from "@/lib/roles";

/**
 * Menu từng khu vực (sitemap: docs/DESIGN.md mục 5). Chỉ import trong Client Component
 * (icon là component — không truyền qua ranh giới Server → Client).
 */
export type AreaNavItem = { label: string; href: string; icon: LucideIcon; /** nhãn NGẮN trên bottom nav (SV, điện thoại) — có giá trị thì mục hiện ở bottom nav; 5 cột 412px chỉ đủ ~9 ký tự */ mobile?: string };
export type AreaNavGroup = { label?: string; items: AreaNavItem[] };

export const AREA_NAV: Record<Role, AreaNavGroup[]> = {
  student: [
    {
      items: [
        { label: "Tổng quan", href: "/sinh-vien", icon: LayoutDashboard, mobile: "Tổng quan" },
        { label: "Đăng ký học phần", href: "/sinh-vien/dang-ky-hoc-phan", icon: BookOpenCheck, mobile: "Đăng ký" },
        // Gđ 12: KHÔNG `mobile` — điện thoại vào từ ô Tổng quan + lời nhắc ở trang Đăng ký
        { label: "Nguyện vọng", href: "/sinh-vien/nguyen-vong", icon: ListOrdered },
        { label: "Thời khóa biểu", href: "/sinh-vien/thoi-khoa-bieu", icon: CalendarDays, mobile: "Lịch học" },
        { label: "Kết quả học tập", href: "/sinh-vien/ket-qua", icon: GraduationCap, mobile: "Kết quả" },
        // Gđ 14: KHÔNG `mobile` — bottom nav đã đủ 5 cột; điện thoại vào từ menu ☰
        { label: "Học phí", href: "/sinh-vien/hoc-phi", icon: Receipt },
        { label: "Chương trình đào tạo", href: "/sinh-vien/chuong-trinh", icon: Route, mobile: "CTĐT" },
        // Gđ 10: KHÔNG có `mobile` — bottom nav đã đủ 5 cột; điện thoại vào bằng nút nổi
        { label: "Trợ lý AI", href: "/sinh-vien/tro-ly", icon: Sparkles },
        { label: "Tài khoản", href: "/sinh-vien/tai-khoan", icon: UserRound },
      ],
    },
  ],
  lecturer: [
    {
      items: [
        { label: "Tổng quan", href: "/giang-vien", icon: LayoutDashboard },
        { label: "Lớp học phần", href: "/giang-vien/lop-hoc-phan", icon: School },
        { label: "Lịch dạy", href: "/giang-vien/lich-day", icon: CalendarDays },
        { label: "Tài khoản", href: "/giang-vien/tai-khoan", icon: UserRound },
      ],
    },
  ],
  admin: [
    { items: [{ label: "Bảng điều khiển", href: "/quan-tri", icon: LayoutDashboard }] },
    {
      label: "Đào tạo",
      items: [
        { label: "Học phần", href: "/quan-tri/hoc-phan", icon: BookText },
        { label: "Học kỳ", href: "/quan-tri/hoc-ky", icon: CalendarRange },
        { label: "Lớp học phần", href: "/quan-tri/lop-hoc-phan", icon: School },
        { label: "Đợt đăng ký", href: "/quan-tri/dot-dang-ky", icon: CalendarClock },
        { label: "Đợt nguyện vọng", href: "/quan-tri/dot-nguyen-vong", icon: ListOrdered },
        { label: "Công nợ học phí", href: "/quan-tri/hoc-phi", icon: Wallet },
      ],
    },
    {
      label: "Danh mục",
      items: [
        { label: "Khoa – ngành", href: "/quan-tri/khoa-nganh", icon: Building2 },
        { label: "Chương trình đào tạo", href: "/quan-tri/chuong-trinh-dao-tao", icon: Route },
      ],
    },
    {
      label: "Hệ thống",
      items: [
        { label: "Tin tức", href: "/quan-tri/tin-tuc", icon: Megaphone },
        { label: "Người dùng", href: "/quan-tri/nguoi-dung", icon: Users },
        { label: "Nhật ký hệ thống", href: "/quan-tri/nhat-ky", icon: ScrollText },
      ],
    },
  ],
};

/** Trang chủ khu vực chỉ khớp chính nó; các mục khác khớp cả trang con. */
export function isAreaNavActive(pathname: string, href: string, areaHome: string): boolean {
  if (href === areaHome) return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * Mục menu ứng với đường dẫn hiện tại (cùng luật tô menu `isAreaNavActive`) — header khu vực v3 hiện tên trang (T7.02).
 * Không khớp (ví dụ /sinh-vien/thong-bao-ca-nhan không có trong menu) → null, header chỉ hiện tên khu vực.
 */
export function findNavItem(role: Role, pathname: string): AreaNavItem | null {
  if (!pathname) return null;
  const home = ROLE_HOME[role];
  for (const item of AREA_NAV[role].flatMap((g) => g.items)) {
    if (isAreaNavActive(pathname, item.href, home)) return item;
  }
  return null;
}
