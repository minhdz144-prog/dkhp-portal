import type { Role } from "@/lib/roles";

/**
 * Tài khoản mẫu do `npm run seed` tạo — hằng số NỘI BỘ cho script kiểm thử (`scripts/check-security.ts`) và
 * `backend/tests/test_seed.py` (kiểm khớp với seed Python). Tài khoản GIẢ, không liên quan tài khoản thật của trường.
 * T7.07: KHÔNG còn hiện trên trang đăng nhập (web dùng như sản phẩm thật) — tài khoản ghi ở README.
 */
export const DEMO_PASSWORD = "LoTrinh@2026";

export const DEMO_ACCOUNTS: { role: Role; username: string; label: string; hint: string }[] = [
  { role: "student", username: "2451010001", label: "Sinh viên", hint: "Khóa 2024 · Kỹ thuật phần mềm" },
  { role: "lecturer", username: "gv001", label: "Giảng viên", hint: "Khoa Công nghệ thông tin" },
  { role: "admin", username: "phongdaotao", label: "Phòng Đào tạo", hint: "Quản trị hệ thống" },
];
