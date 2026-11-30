/** Vai trò trong hệ thống và khu vực tương ứng — dùng chung cho auth, proxy, menu. */
export const ROLES = ["admin", "lecturer", "student"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_HOME: Record<Role, string> = {
  admin: "/quan-tri",
  lecturer: "/giang-vien",
  student: "/sinh-vien",
};

/** Trang đổi mật khẩu lần đầu (T11.03) — nơi DUY NHẤT tới được khi còn cờ (ngoài đăng xuất). */
export const FIRST_PASSWORD_PATH = "/doi-mat-khau-lan-dau";

export const ROLE_LABEL: Record<Role, string> = {
  admin: "Phòng Đào tạo",
  lecturer: "Giảng viên",
  student: "Sinh viên",
};

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

/** Khu vực (theo tiền tố URL) mà 1 đường dẫn thuộc về, hoặc null nếu là trang công khai. */
export function areaOfPath(pathname: string): Role | null {
  for (const role of ROLES) {
    const home = ROLE_HOME[role];
    if (pathname === home || pathname.startsWith(`${home}/`)) return role;
  }
  return null;
}

/** Ký tự điều khiển (tab, xuống dòng, NUL, DEL…) — không bao giờ hợp lệ trong đường dẫn chuyển hướng. */
const CONTROL_CHARS = /[\x00-\x1F\x7F]/;

/**
 * Chọn trang chuyển tới sau đăng nhập, CHỐNG open redirect:
 * chỉ chấp nhận đường dẫn nội bộ ("/..."; không "//", không "\") và thuộc đúng khu vực của vai trò.
 * Ngược lại → về trang chủ của vai trò.
 * Chặn cả KÝ TỰ ĐIỀU KHIỂN (review bảo mật T6.02): trình duyệt bỏ tab/xuống dòng trong URL → "/\t/evil.example"
 * qua được kiểm tra "//" nhưng trình duyệt hiểu thành "//evil.example" = chuyển ra trang ngoài.
 */
export function safeRedirectPath(next: string | null | undefined, role: Role): string {
  const home = ROLE_HOME[role];
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.includes("\\") || CONTROL_CHARS.test(next)) return home;
  const area = areaOfPath(next.split("?")[0]);
  if (area !== null && area !== role) return home;
  return next;
}
