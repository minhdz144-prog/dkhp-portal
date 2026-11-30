import { z } from "zod";
import { NEWS_CATEGORY_SLUGS } from "@/lib/news-categories";

/** Tham số danh sách thông báo công khai (searchParams) — giá trị rác về mặc định. */
export const newsQuerySchema = z.object({
  q: z.string().trim().max(100).catch(""),
  page: z.coerce.number().int().min(1).max(1000).catch(1),
});


/** Tạo/sửa tin (Phòng Đào tạo). Nội dung là VĂN BẢN THƯỜNG — server chuyển sang HTML an toàn. */
export const newsInputSchema = z.object({
  title: z.string().trim().min(10, "Tiêu đề tối thiểu 10 ký tự.").max(300, "Tiêu đề tối đa 300 ký tự."),
  tag: z.string().trim().max(30, "Nhãn tối đa 30 ký tự."),
  category: z.enum(NEWS_CATEGORY_SLUGS as [string, ...string[]], { error: "Chọn chuyên mục." }),
  excerpt: z.string().trim().max(500, "Tóm tắt tối đa 500 ký tự."),
  /** chỉ áp dụng cho tin do hệ thống tạo; tin thu thập từ trường giữ nguyên nội dung gốc */
  content: z.string().trim().max(20_000, "Nội dung tối đa 20.000 ký tự."),
  isPublished: z.boolean(),
});

export type NewsInput = z.infer<typeof newsInputSchema>;

export const adminNewsQuerySchema = z.object({
  q: z.string().trim().max(100).catch(""),
  category: z.enum(NEWS_CATEGORY_SLUGS as [string, ...string[]]).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
  pageSize: z.coerce.number().int().min(5).max(100).catch(20),
});
