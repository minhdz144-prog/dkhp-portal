import { apiSend } from "@/lib/api/server";
import type { ServiceResult } from "@/types/result";

/** Nội dung tệp do backend dựng (allowlist từng trường — `backend/app/services/export_service.py`); Next chỉ đóng gói thành tệp. */
export type MyDataExport = {
  meta: { generatedAt: string; truncated: boolean };
  profile: { studentCode?: string; username?: string };
} & Record<string, unknown>;

/** Dữ liệu của CHÍNH sinh viên đang đăng nhập (T11.02) — tối đa 3 lần/ngày, mỗi lần ghi nhật ký. */
export async function exportMyData(): Promise<ServiceResult<MyDataExport>> {
  return apiSend<MyDataExport>("POST", "/me/export");
}
