import type { CurrentUser } from "@/lib/auth-guard";
import { apiGet } from "@/lib/api/server";

/**
 * Hồ sơ của CHÍNH người đang đăng nhập (trang Tài khoản) — chỉ đọc; sửa hồ sơ do Phòng Đào tạo thực hiện.
 * Từ T6.04: backend FastAPI `GET /me/profile` (`backend/app/services/profile_service.py`), đối chiếu golden với bản TS cũ.
 */
export async function getMyProfile(_actor: CurrentUser): Promise<{ label: string; value: string }[]> {
  return apiGet<{ label: string; value: string }[]>("/me/profile");
}
