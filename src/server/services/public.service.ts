import { cacheLife, cacheTag } from "next/cache";
import { apiGet, apiGetOrNull, seg } from "@/lib/api/server";
import type { NttProgram, NttRegulation } from "@/types/ntt-data";
import regulationsJson from "../../../data/ntt/regulations.json";

/**
 * DỮ LIỆU CỔNG CÔNG KHAI (T3.03) — mọi hàm dùng `'use cache'` (Next 16 Cache Components):
 * kết quả được cache ở server, trang công khai chuyển tức thì và không gọi backend mỗi lượt xem.
 * Gắn tag để làm mới khi Phòng Đào tạo sửa dữ liệu: `updateTag("news")`, `updateTag("catalog")`.
 *
 * Từ T6.04 (gói A): dữ liệu do backend FastAPI trả (`GET /public/*` — `backend/app/services/public_service.py`),
 * đã đối chiếu golden master với bản TS cũ: 14/14 khớp. Gọi `apiGet(…, { auth: false })` — KHÔNG đọc cookie/header
 * (không được phép trong phạm vi cache, và dữ liệu công khai không phụ thuộc người xem).
 */

export type NewsListItem = {
  slug: string;
  title: string;
  tag: string | null;
  category: string;
  publishedAt: string;
  excerpt: string;
  thumbnail: string | null;
  views: number;
};

export type NewsDetail = NewsListItem & {
  contentHtml: string;
  attachments: { name: string; url: string }[];
  sourceUrl: string | null;
  sourceName: string | null;
};

export const NEWS_PAGE_SIZE = 12;

const PUBLIC = { auth: false } as const;

export async function listNews(params: { category: string | null; q: string; page: number }) {
  "use cache";
  cacheLife("hours");
  cacheTag("news");
  return apiGet<{ items: NewsListItem[]; total: number; page: number; pageCount: number }>("/public/news", {
    ...PUBLIC,
    query: { category: params.category, q: params.q, page: params.page },
  });
}

export async function getNewsBySlug(slug: string): Promise<NewsDetail | null> {
  "use cache";
  cacheLife("hours");
  cacheTag("news");
  return apiGetOrNull<NewsDetail>(`/public/news/${seg(slug)}`, PUBLIC);
}

/** Tin liên quan cùng chuyên mục (trừ chính bài). */
export async function relatedNews(category: string, exceptSlug: string) {
  "use cache";
  cacheLife("hours");
  cacheTag("news");
  return apiGet<NewsListItem[]>("/public/news-related", { ...PUBLIC, query: { category, except: exceptSlug } });
}

/** Tin mới nhất của TỪNG chuyên mục + 10 tin mới nhất — cho trang chủ. */
export async function latestNewsByCategory(perCategory = 4) {
  "use cache";
  cacheLife("hours");
  cacheTag("news");
  return apiGet<{ byCategory: Record<string, NewsListItem[]>; latest: NewsListItem[] }>("/public/news-latest", {
    ...PUBLIC,
    query: { perCategory },
  });
}

/** Các đợt đăng ký của học kỳ hiện tại — CHỈ ngày giờ (trạng thái tính ở client theo giờ hiện tại). */
export async function currentRegistrationPeriods() {
  "use cache";
  cacheLife("minutes");
  cacheTag("catalog");
  return apiGet<{
    semesterName: string | null;
    periods: { id: string; name: string; openAt: string; cancelDeadline: string | null; closeAt: string; cohorts: number[] }[];
  }>("/public/registration-periods", PUBLIC);
}

export type PublicProgram = NttProgram & { hasCurriculum: boolean };

/** Danh mục ngành (bảng của trường) + đánh dấu ngành có CTĐT chi tiết trong hệ thống. */
export async function listPrograms(): Promise<PublicProgram[]> {
  "use cache";
  cacheLife("days");
  cacheTag("catalog");
  return apiGet<PublicProgram[]>("/public/programs", PUBLIC);
}

export type PublicCurriculum = {
  majorCode: string;
  majorName: string;
  cohort: number;
  totalCredits: number;
  source: string;
  officialUrl: string | null;
  semesters: { index: number; credits: number; courses: { code: string; name: string; credits: number; type: string; prerequisites: string[] }[] }[];
};

/** CTĐT dạng cây của 1 ngành (khóa mới nhất có trong hệ thống). */
export async function getPublicCurriculum(majorCode: string): Promise<PublicCurriculum | null> {
  "use cache";
  cacheLife("days");
  cacheTag("catalog");
  return apiGetOrNull<PublicCurriculum>(`/public/curricula/${seg(majorCode)}`, PUBLIC);
}

export async function listFaculties() {
  "use cache";
  cacheLife("days");
  cacheTag("catalog");
  return apiGet<{ slug: string; name: string; type: "khoa" | "vien" | "trung-tam"; website: string | null; majors: { code: string; name: string }[] }[]>(
    "/public/faculties",
    PUBLIC,
  );
}

/** Văn bản – quy định: dữ liệu TĨNH thu thập sẵn (`data/ntt/regulations.json`) — không có DB/logic → giữ ở Next. */
export function listRegulations(): NttRegulation[] {
  return regulationsJson as NttRegulation[];
}
