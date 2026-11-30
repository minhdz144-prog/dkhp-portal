import type { Role } from "@/lib/roles";

/**
 * Neo của từng vai trò trên trang `/huong-dan` — tệp RIÊNG, không import nội dung/timeline: menu người dùng (có ở MỌI
 * trang khu vực) chỉ cần đường dẫn, không kéo chữ hướng dẫn + số liệu video vào gói JS của trình duyệt.
 */
export const GUIDE_ANCHOR: Record<Role, string> = {
  student: "sinh-vien",
  lecturer: "giang-vien",
  admin: "phong-dao-tao",
};

export const GUIDE_PATH = "/huong-dan";

export function guideHrefForRole(role: Role): string {
  return `${GUIDE_PATH}#${GUIDE_ANCHOR[role]}`;
}
