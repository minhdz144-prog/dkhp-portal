import { apiGet, apiSend, seg } from "@/lib/api/server";
import type { CurrentUser } from "@/lib/auth-guard";
import type { ServiceResult } from "@/types/result";
import type { NewsInput } from "@/validations/news";
import type { Paginated } from "./course.service";

/* T6.04 (đọc, đối chiếu golden master) + T6.05 (ghi): mọi hàm của tệp này gọi backend FastAPI. */

/**
 * QUẢN LÝ TIN TỨC (Phòng Đào tạo). Hai loại tin:
 *  - tin THU THẬP từ trường (có `sourceUrl`): chỉ sửa tiêu đề/chuyên mục/tóm tắt/ẩn-hiện, GIỮ nguyên nội dung gốc
 *  - tin do HỆ THỐNG tạo: soạn bằng văn bản thường → `plainTextToHtml` (an toàn XSS theo cách xây dựng)
 * Action gọi `updateTag("news")` → cổng công khai (dữ liệu `'use cache'`) cập nhật ngay.
 */

export type AdminNewsRow = {
  id: string;
  slug: string;
  title: string;
  tag: string | null;
  category: string;
  excerpt: string;
  publishedAt: string;
  isPublished: boolean;
  isCrawled: boolean;
  /** văn bản để sửa (chỉ tin hệ thống tạo) */
  content: string;
};


export async function listAdminNews(query: { q: string; category?: string; page: number; pageSize: number }): Promise<Paginated<AdminNewsRow>> {
  return apiGet<Paginated<AdminNewsRow>>("/admin/news", { query: { q: query.q, category: query.category, page: query.page, pageSize: query.pageSize } });
}

/* T6.05 gói C: lưu/xóa tin gọi FastAPI (`news_admin_service.py`, transaction + AuditLog). Tin thu thập giữ nguyên
 * nội dung gốc; tin hệ thống: văn bản thường → `plain_text_to_html` (escape trước — an toàn XSS theo cách xây dựng). */

export async function saveNews(id: string | null, input: NewsInput, _actor: CurrentUser): Promise<ServiceResult<{ id: string; slug: string }>> {
  return id === null ? apiSend("POST", "/admin/news", input) : apiSend("PUT", `/admin/news/${seg(id)}`, input);
}

export async function deleteNews(id: string, _actor: CurrentUser): Promise<ServiceResult<{ id: string }>> {
  return apiSend<{ id: string }>("DELETE", `/admin/news/${seg(id)}`);
}
